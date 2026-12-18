/**
 * Sparse SH irradiance bake for static architectural volumes (stadium/shelters).
 * Multi-bounce diffuse via patch radiosity using shader-skills `diffusePatchWeight`,
 * sky fill via `hemisphereLight`, then project gathered radiance into L0+L1 SH.
 *
 * Leak prevention: probes whose centers lie inside solid AABB shells are invalidated.
 */
import { accumulateSh, clampShNonNegativeL0, createSh, evaluateSh, scaleSh, SH_FLOATS } from './sh.js'
import { diffusePatchWeight, hemisphereLight } from './diffuse-patch.js'

const PI = Math.PI
const INV_PI = 1 / PI

/**
 * @typedef {{ min: number[], max: number[], albedo: number[], emit?: number[] }} GiOccluder
 * @typedef {{ origin: number[], size: number[], resolution: number[], occluders: GiOccluder[], sky: number[], ground: number[], snowAlbedo?: number[], bounces?: number, samples?: number, densifyWalls?: boolean }} BakeOptions
 */

function aabbCenter(o) {
  return [(o.min[0] + o.max[0]) * 0.5, (o.min[1] + o.max[1]) * 0.5, (o.min[2] + o.max[2]) * 0.5]
}

function aabbExtents(o) {
  return [o.max[0] - o.min[0], o.max[1] - o.min[1], o.max[2] - o.min[2]]
}

/** Six axis-aligned faces as radiosity patches (outward normals). */
function aabbFacePatches(o) {
  const c = aabbCenter(o)
  const e = aabbExtents(o)
  const [ax, ay, az] = [Math.max(e[0], 1e-4), Math.max(e[1], 1e-4), Math.max(e[2], 1e-4)]
  return [
    { c: [o.max[0], c[1], c[2]], n: [1, 0, 0], area: ay * az },
    { c: [o.min[0], c[1], c[2]], n: [-1, 0, 0], area: ay * az },
    { c: [c[0], o.max[1], c[2]], n: [0, 1, 0], area: ax * az },
    { c: [c[0], o.min[1], c[2]], n: [0, -1, 0], area: ax * az },
    { c: [c[0], c[1], o.max[2]], n: [0, 0, 1], area: ax * ay },
    { c: [c[0], c[1], o.min[2]], n: [0, 0, -1], area: ax * ay },
  ]
}

export function pointInAabb(x, y, z, o, inflate = 0) {
  return (
    x >= o.min[0] - inflate &&
    x <= o.max[0] + inflate &&
    y >= o.min[1] - inflate &&
    y <= o.max[1] + inflate &&
    z >= o.min[2] - inflate &&
    z <= o.max[2] + inflate
  )
}

/** Distance to AABB surface (negative inside). */
export function signedDistanceAabb(x, y, z, o) {
  const cx = (o.min[0] + o.max[0]) * 0.5
  const cy = (o.min[1] + o.max[1]) * 0.5
  const cz = (o.min[2] + o.max[2]) * 0.5
  const hx = (o.max[0] - o.min[0]) * 0.5
  const hy = (o.max[1] - o.min[1]) * 0.5
  const hz = (o.max[2] - o.min[2]) * 0.5
  const qx = Math.abs(x - cx) - hx
  const qy = Math.abs(y - cy) - hy
  const qz = Math.abs(z - cz) - hz
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0))
  const inside = Math.min(Math.max(qx, qy, qz), 0)
  return outside + inside
}

function fibSphere(i, n) {
  const z = 1 - (2 * (i + 0.5)) / n
  const r = Math.sqrt(Math.max(0, 1 - z * z))
  const phi = i * 2.399963229728653
  return [Math.cos(phi) * r, z, Math.sin(phi) * r]
}

/**
 * @param {BakeOptions} options
 */
export function bakeIrradianceProbes(options) {
  const {
    origin,
    size,
    resolution: res,
    occluders,
    sky,
    ground,
    snowAlbedo = [0.86, 0.92, 0.98],
    bounces = 2,
    samples = 48,
  } = options
  const [nx, ny, nz] = res
  const count = nx * ny * nz
  const coeffs = new Float32Array(count * SH_FLOATS)
  const valid = new Float32Array(count)
  const spacing = [size[0] / Math.max(1, nx - 1), size[1] / Math.max(1, ny - 1), size[2] / Math.max(1, nz - 1)]

  // Surfel cache: 6 faces per occluder AABB + a ground snow slab (glsl-studies snow albedo).
  const patches = []
  for (const o of occluders) {
    for (const face of aabbFacePatches(o)) {
      patches.push({
        c: face.c,
        n: face.n,
        area: Math.max(face.area, 1e-4),
        albedo: o.albedo,
        radiosity: o.emit ? o.emit.slice() : [0, 0, 0],
        direct: [0, 0, 0],
      })
    }
  }
  const groundY = origin[1]
  patches.push({
    c: [origin[0] + size[0] * 0.5, groundY, origin[2] + size[2] * 0.5],
    n: [0, 1, 0],
    area: size[0] * size[2],
    albedo: snowAlbedo,
    radiosity: [0, 0, 0],
    direct: [0, 0, 0],
  })
  const hemi = new Float32Array(3)
  for (const p of patches) {
    hemisphereLight(p.n[0], p.n[1], p.n[2], sky[0], sky[1], sky[2], ground[0], ground[1], ground[2], hemi)
    // Artist-unit Lambert: albedo * hemisphere (pi folded into sky colours already).
    p.direct[0] = p.albedo[0] * hemi[0]
    p.direct[1] = p.albedo[1] * hemi[1]
    p.direct[2] = p.albedo[2] * hemi[2]
    p.radiosity[0] = p.direct[0]
    p.radiosity[1] = p.direct[1]
    p.radiosity[2] = p.direct[2]
  }

  // Jacobi radiosity iterations (energy-conserving: bounce *= albedo * form factor).
  for (let bounce = 0; bounce < bounces; bounce++) {
    const next = patches.map((p) => p.radiosity.slice())
    for (let i = 0; i < patches.length; i++) {
      const recv = patches[i]
      let ir = 0
      let ig = 0
      let ib = 0
      for (let j = 0; j < patches.length; j++) {
        if (i === j) continue
        const send = patches[j]
        const w = diffusePatchWeight(
          recv.c[0],
          recv.c[1],
          recv.c[2],
          recv.n[0],
          recv.n[1],
          recv.n[2],
          send.c[0],
          send.c[1],
          send.c[2],
          send.n[0],
          send.n[1],
          send.n[2],
          send.area,
        )
        ir += send.radiosity[0] * w
        ig += send.radiosity[1] * w
        ib += send.radiosity[2] * w
      }
      next[i][0] = recv.direct[0] + recv.albedo[0] * ir
      next[i][1] = recv.direct[1] + recv.albedo[1] * ig
      next[i][2] = recv.direct[2] + recv.albedo[2] * ib
    }
    for (let i = 0; i < patches.length; i++) patches[i].radiosity = next[i]
  }

  const tmp = createSh()
  const irr = new Float32Array(3)
  for (let iz = 0; iz < nz; iz++) {
    for (let iy = 0; iy < ny; iy++) {
      for (let ix = 0; ix < nx; ix++) {
        const index = ix + nx * (iy + ny * iz)
        const px = origin[0] + ix * spacing[0]
        const py = origin[1] + iy * spacing[1]
        const pz = origin[2] + iz * spacing[2]

        let leak = false
        let wallDist = Infinity
        for (const o of occluders) {
          if (pointInAabb(px, py, pz, o, -0.02)) {
            leak = true
            break
          }
          wallDist = Math.min(wallDist, Math.abs(signedDistanceAabb(px, py, pz, o)))
        }
        if (leak) {
          valid[index] = 0
          continue
        }
        valid[index] = 1

        tmp.fill(0)
        const sampleBoost = wallDist < 0.35 ? 1.45 : 1
        const nSamples = Math.min(96, Math.round(samples * sampleBoost))
        const weight = (4 * PI) / nSamples
        for (let s = 0; s < nSamples; s++) {
          const [dx, dy, dz] = fibSphere(s, nSamples)
          hemisphereLight(dx, dy, dz, sky[0], sky[1], sky[2], ground[0], ground[1], ground[2], hemi)
          let r = hemi[0]
          let g = hemi[1]
          let b = hemi[2]
          // Gather bounced patch radiance along the sample (cosine form → SH).
          for (const p of patches) {
            const w = diffusePatchWeight(px, py, pz, dx, dy, dz, p.c[0], p.c[1], p.c[2], p.n[0], p.n[1], p.n[2], p.area)
            r += p.radiosity[0] * w
            g += p.radiosity[1] * w
            b += p.radiosity[2] * w
          }
          // Contact darkening near walls (shader-skills calcAO spirit: closer → less open sky).
          const ao = wallDist < 1.2 ? Math.max(0.35, 1 - 0.42 * (1.2 - wallDist)) : 1
          accumulateSh(tmp, dx, dy, dz, r * ao, g * ao, b * ao, weight)
        }
        scaleSh(tmp, INV_PI)
        clampShNonNegativeL0(tmp)
        // Sanity: evaluate up irradiance stays finite.
        evaluateSh(tmp, 0, 1, 0, irr)
        coeffs.set(tmp, index * SH_FLOATS)
      }
    }
  }

  return {
    origin: origin.slice(),
    size: size.slice(),
    resolution: res.slice(),
    spacing,
    coeffs,
    valid,
    patchCount: patches.length,
  }
}

/** Trilinear sample of SH field → irradiance for a normal. */
export function sampleProbeIrradiance(field, x, y, z, nx, ny, nz, out = new Float32Array(3)) {
  const [ox, oy, oz] = field.origin
  const [sx, sy, sz] = field.spacing
  const [rx, ry, rz] = field.resolution
  const fx = sx > 0 ? (x - ox) / sx : 0
  const fy = sy > 0 ? (y - oy) / sy : 0
  const fz = sz > 0 ? (z - oz) / sz : 0
  const x0 = Math.max(0, Math.min(rx - 1, Math.floor(fx)))
  const y0 = Math.max(0, Math.min(ry - 1, Math.floor(fy)))
  const z0 = Math.max(0, Math.min(rz - 1, Math.floor(fz)))
  const x1 = Math.min(rx - 1, x0 + 1)
  const y1 = Math.min(ry - 1, y0 + 1)
  const z1 = Math.min(rz - 1, z0 + 1)
  const tx = Math.min(1, Math.max(0, fx - x0))
  const ty = Math.min(1, Math.max(0, fy - y0))
  const tz = Math.min(1, Math.max(0, fz - z0))

  const sh = createSh()
  let wSum = 0
  const corners = [
    [x0, y0, z0, (1 - tx) * (1 - ty) * (1 - tz)],
    [x1, y0, z0, tx * (1 - ty) * (1 - tz)],
    [x0, y1, z0, (1 - tx) * ty * (1 - tz)],
    [x1, y1, z0, tx * ty * (1 - tz)],
    [x0, y0, z1, (1 - tx) * (1 - ty) * tz],
    [x1, y0, z1, tx * (1 - ty) * tz],
    [x0, y1, z1, (1 - tx) * ty * tz],
    [x1, y1, z1, tx * ty * tz],
  ]
  for (const [ix, iy, iz, w] of corners) {
    const index = ix + rx * (iy + ry * iz)
    const v = field.valid[index]
    if (!v || w <= 0) continue
    const base = index * SH_FLOATS
    for (let k = 0; k < SH_FLOATS; k++) sh[k] += field.coeffs[base + k] * w * v
    wSum += w * v
  }
  if (wSum > 1e-6) scaleSh(sh, 1 / wSum)
  else sh.fill(0)
  return evaluateSh(sh, nx, ny, nz, out)
}
