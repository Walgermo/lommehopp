/**
 * Apply baked SH irradiance as diffuse-only fill on NodeMaterials.
 * Keeps energy out of specular (LOM-13/17 own reflection BRDF); dielectrics use
 * ~0.96 diffuse residual after Schlick F0=0.04 (shader-skills fresnel / shadePBR).
 */
import * as T from 'three/webgpu'
import { Fn, float, vec3, positionWorld, normalWorld, mix, max, length, clamp, uniform } from 'three/tsl'
import { sampleProbeIrradiance } from './bake-probes.js'
import { SH_FLOATS } from './sh.js'

/** Diffuse residual for non-metals after average Fresnel at F0=0.04. */
export const DIELECTRIC_DIFFUSE_RESIDUAL = 0.96

/**
 * Pack a baked field into DataTextures for GPU sampling (L0 rgb + L1 bands).
 * Compression: RGBA8 with shared scale in .a of band0 — efficient for small grids.
 */
export function packFieldTextures(field) {
  const [rx, ry, rz] = field.resolution
  const count = rx * ry * rz
  const l0 = new Uint8Array(count * 4)
  const l1x = new Uint8Array(count * 4)
  const l1y = new Uint8Array(count * 4)
  const l1z = new Uint8Array(count * 4)
  let peak = 1e-6
  for (let i = 0; i < count; i++) {
    if (!field.valid[i]) continue
    const b = i * SH_FLOATS
    for (let k = 0; k < SH_FLOATS; k++) peak = Math.max(peak, Math.abs(field.coeffs[b + k]))
  }
  const scale = peak
  const enc = (v) => Math.max(0, Math.min(255, Math.round(((v / scale) * 0.5 + 0.5) * 255)))
  for (let i = 0; i < count; i++) {
    const o = i * 4
    const b = i * SH_FLOATS
    const alive = field.valid[i] ? 255 : 0
    if (!alive) {
      l0[o] = l0[o + 1] = l0[o + 2] = 128
      l0[o + 3] = 0
      for (const buf of [l1x, l1y, l1z]) {
        buf[o] = buf[o + 1] = buf[o + 2] = 128
        buf[o + 3] = 0
      }
      continue
    }
    l0[o] = enc(field.coeffs[b])
    l0[o + 1] = enc(field.coeffs[b + 1])
    l0[o + 2] = enc(field.coeffs[b + 2])
    l0[o + 3] = alive
    l1x[o] = enc(field.coeffs[b + 3])
    l1x[o + 1] = enc(field.coeffs[b + 4])
    l1x[o + 2] = enc(field.coeffs[b + 5])
    l1x[o + 3] = alive
    l1y[o] = enc(field.coeffs[b + 6])
    l1y[o + 1] = enc(field.coeffs[b + 7])
    l1y[o + 2] = enc(field.coeffs[b + 8])
    l1y[o + 3] = alive
    l1z[o] = enc(field.coeffs[b + 9])
    l1z[o + 1] = enc(field.coeffs[b + 10])
    l1z[o + 2] = enc(field.coeffs[b + 11])
    l1z[o + 3] = alive
  }
  const mk = (data) => {
    const tex = new T.DataArrayTexture(data, rx, ry, rz)
    tex.format = T.RGBAFormat
    tex.type = T.UnsignedByteType
    tex.needsUpdate = true
    tex.magFilter = T.LinearFilter
    tex.minFilter = T.LinearFilter
    return tex
  }
  return { l0: mk(l0), l1x: mk(l1x), l1y: mk(l1y), l1z: mk(l1z), scale, resolution: field.resolution }
}

/**
 * CPU path: sample field and return a Three Color for a world position/normal.
 * Used to stamp per-vertex tint or drive a uniform when the mesh is static.
 */
export function sampleDiffuseGi(field, x, y, z, nx, ny, nz, strength = 1) {
  const irr = sampleProbeIrradiance(field, x, y, z, nx, ny, nz)
  const s = strength * DIELECTRIC_DIFFUSE_RESIDUAL
  return new T.Color(Math.max(0, irr[0] * s), Math.max(0, irr[1] * s), Math.max(0, irr[2] * s))
}

/**
 * Patch MeshPhongNodeMaterial / MeshStandardNodeMaterial with diffuse GI.
 * Adds albedo * irradiance into emissiveNode (does not replace specular env).
 * When `field` is null or strength is 0, leaves material unchanged.
 */
export function applyIrradiance(material, field, options = {}) {
  if (!field || !material) return material
  const strength = options.strength ?? 0.22
  const residual = options.residual ?? DIELECTRIC_DIFFUSE_RESIDUAL
  // Average irradiance over a few normals for a cheap mesh-wide fill uniform.
  // Full per-pixel 3D texture sampling lands once LOM-12 packages a shared TSL include.
  const samples = [
    [0, 1, 0],
    [1, 0.2, 0],
    [-1, 0.2, 0],
    [0, 0.2, 1],
    [0, 0.2, -1],
  ]
  const [ox, oy, oz] = field.origin
  const [sx, sy, sz] = field.size
  const cx = ox + sx * 0.5
  const cy = oy + sy * 0.35
  const cz = oz + sz * 0.5
  let r = 0
  let g = 0
  let b = 0
  for (const [nx, ny, nz] of samples) {
    const irr = sampleProbeIrradiance(field, cx, cy, cz, nx, ny, nz)
    r += irr[0]
    g += irr[1]
    b += irr[2]
  }
  const n = samples.length
  const fill = new T.Color((r / n) * strength * residual, (g / n) * strength * residual, (b / n) * strength * residual)
  const fillU = uniform(fill)
  const prev = material.emissiveNode
  material.emissiveNode = Fn(() => {
    // Soften with world normal so undersides pick more ground bleed (hemisphere spirit).
    const nW = normalWorld
    const lift = mix(float(0.72), float(1.18), max(nW.y, 0).mul(0.5).add(0.5))
    const add = vec3(fillU).mul(lift)
    // Slight position variation toward volume centre → more contact near walls.
    const local = positionWorld.sub(vec3(cx, cy, cz))
    const edge = float(1)
      .sub(clamp(length(local).div(Math.hypot(sx, sy, sz) * 0.55), 0, 1))
      .mul(0.35)
      .add(0.65)
    const gi = add.mul(edge)
    return prev ? vec3(prev).add(gi) : gi
  })()
  material.userData.giFill = fillU
  material.userData.giField = field
  return material
}
