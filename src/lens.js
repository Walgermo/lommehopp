import { METRE } from './physics.js'
import { displayDetail, focusDetail } from './gpu/focus-detail.js'
import * as T from 'three/webgpu'
import {
  Fn,
  Loop,
  If,
  Break,
  float,
  int,
  bool,
  vec2,
  vec3,
  vec4,
  mat2,
  uniform,
  texture,
  uv,
  screenCoordinate,
  mix,
  max,
  min,
  abs,
  dot,
  length,
  normalize,
  smoothstep,
  exp,
  pow,
  floor,
  fract,
  sin,
  cos,
  clamp,
  select,
  step,
  all,
  lessThan,
  greaterThan,
} from 'three/tsl'
import { blurLimit, FOCUS_MARGIN, miniatureCoC, pullRoute, thinLensAperture } from './gpu/miniature.js'
import { BOKEH_TAPS, BOKEH_TAPS_LIVE, makeBokeh } from './gpu/bokeh.js'
import { worldToFilm } from './gpu/lens-projection.js'
import { makeEdgeSpray } from './edge-spray.js'
import { hash12 } from './gpu/noise.js'
import { makeShaderQuad } from './gpu/shader-quad.js'
import { volumeSunTint } from './gpu/architectural-light.js'
import { beginDepthlessSkyCapture, endDepthlessSkyCapture, withSkyDome } from './gpu/atmosphere-pass.js'
import { filmDistance, makeViewZTarget, unpackViewZ, viewZCoverage, viewZSamples } from './gpu/view-z-mrt.js'
import { primeDepthAttachment } from './gpu/metal-depth-stencil.js'
import { cutoutMode, withCutoutCoverage } from './gpu/cutout.js'
import { cameraCut, installScreenAO, makeScreenAO } from './gpu/screen-ao.js'
import { pageSearch, renderFeatures } from './graphics.js'
import { displayTransform, fjordGrade, hdrType, makeExposureMeter, PICTURES, withDirectPicture } from './gpu/picture.js'
import { makeBloom } from './gpu/bloom.js'

// Rolling, world-aligned bed. Split 16-bit local elevation into two
// channels for bilinear filtering even on devices without float filtering.
function hollowMap(terrain) {
  const w = 64,
    data = new Uint8Array(w * w * 4)
  const tex = new T.DataTexture(data, w, w)
  tex.magFilter = tex.minFilter = T.LinearFilter
  const origin = new T.Vector3(Infinity, 0, 0)
  function sample(x, s) {
    x = 32 * Math.round(x / 32)
    s = 32 * Math.round(s / 32)
    if (origin.x === x && origin.z === s) return
    const h = terrain.height
    origin.set(x, h(x, s), s)
    for (let j = 0; j < w; j++)
      for (let i = 0; i < w; i++) {
        const a = x + i * 2 - 63,
          b = s + j * 2 - 63
        const y = h(a, b),
          k = (j * w + i) * 4
        const code = T.MathUtils.clamp(Math.round((y - origin.y + 128) * 255), 0, 65535)
        data[k] = code >> 8
        data[k + 1] = code & 255
        const curve = (h(a, b - 7) + h(a, b + 7) + h(a - 7, b) + h(a + 7, b)) * 0.25 - y
        data[k + 2] = Math.round(255 * T.MathUtils.smoothstep(curve, 0.025, 0.72))
        data[k + 3] = Math.round(255 * T.MathUtils.smoothstep(-curve, 0.055, 0.84))
      }
    tex.needsUpdate = true
  }
  return { tex, origin, sample }
}

const hash2 = Fn(([p]) => fract(float(52.982).mul(fract(dot(p, vec2(0.06711056, 0.00583715))))))

const valueNoise = Fn(([p]) => {
  const i = floor(p)
  const f = fract(p)
  const u = f.mul(f).mul(float(3).sub(f.mul(2)))
  const a = hash2(i)
  const b = hash2(i.add(vec2(1, 0)))
  const c = hash2(i.add(vec2(0, 1)))
  const d = hash2(i.add(vec2(1, 1)))
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y)
})

function filmDepth(u, packed) {
  return select(packed.lessThan(0.001), u.far, packed)
}

function shaftsFragment(u) {
  return Fn(() => {
    const tex = uv()
    // Packed linear view-Z (colour R) — never a DepthTexture (Metal LOM-29).
    const viewZ = unpackViewZ(u.viewZ.sample(tex))
    // At unit view distance the inverse film transform gives the world
    // ray. w=0 removes camera translation, even far down a long descent.
    const direction = u.filmToWorld.mul(vec4(tex, 1, 0)).xyz
    const farD = min(length(direction).mul(filmDepth(u, viewZ)), select(u.night.greaterThan(0.5), float(21), float(38)))
    const ray = normalize(direction)
    const jitter = fract(float(52.982).mul(fract(dot(screenCoordinate.xy, vec2(0.06711056, 0.00583715)))))
    const count = select(u.quality.greaterThan(1.5), int(18), int(9))
    // At night, spend the same number of steps closer to the emitter.
    // A uniform 2.3-unit stride can skip the bright core of a narrow beam.
    const night = u.night.greaterThan(0.5)
    const linearStride = farD.div(float(count))
    const closest = clamp(dot(ray, u.source.sub(u.origin)), 0, farD)
    const start = closest.sqrt().negate()
    const beamStride = max(0, farD.sub(closest)).sqrt().sub(start).div(float(count))
    const sunlight = select(night, float(0), float(0.68))
    const fog = vec3(0).toVar()
    const tr = float(1).toVar()
    const scatter = float(0.0024).add(u.weather.x.mul(0.002))
    const g = float(0.71)
    const g2 = g.mul(g)
    const muAxis = dot(ray, u.axis)
    const xPhase = max(0.001, float(1).add(g2).sub(g.mul(2).mul(muAxis)))
    const alignment = float(1).sub(g2).div(xPhase.sqrt().mul(float(12.56637).mul(xPhase)))

    Loop({ start: int(0), end: int(18), type: 'int', condition: '<' }, ({ i }) => {
      If(i.equal(count), () => {
        Break()
      })
      const a = start.add(beamStride.mul(float(i)))
      const b = a.add(beamStride)
      const lo = a.mul(abs(a))
      const stride = select(night, b.mul(abs(b)).sub(lo), linearStride)
      const reach = select(
        night,
        closest.add(lo).add(stride.mul(mix(0.5, jitter, 0.44))),
        float(i).add(jitter).mul(linearStride),
      )
      const p = u.origin.add(ray.mul(reach))
      const extinction = float(0).toVar()
      extinction.assign(scatter)
      const light = vec3(0).toVar()
      light.assign(u.sunTint.mul(float(0.32).add(alignment.mul(3.7))).mul(sunlight))
      If(night, () => {
        const delta = p.sub(u.source)
        const d2 = max(0.055, dot(delta, delta))
        const beamRay = delta.mul(d2.inverseSqrt())
        const cone = smoothstep(0.834, 0.988, dot(beamRay, u.axis))
        const mu = dot(ray, beamRay).negate()
        const hgNeg = float(1)
          .sub(float(0.1936))
          .div(max(0.001, float(1).add(0.1936).add(mu.mul(0.88))).pow(1.5).mul(12.56637))
        const hgPos = float(1)
          .sub(float(0.4356))
          .div(max(0.001, float(1).add(0.4356).sub(mu.mul(1.32))).pow(1.5).mul(12.56637))
        const hg = mix(hgNeg, hgPos, 0.73)
        light.assign(vec3(0))
        If(cone.greaterThan(0), () => {
          // Midpoint along the lamp-to-mist segment in linear film space.
          // Reuse the packed colour pass. Reject off-screen probes and
          // nearer foreground (especially the back of the rider's helmet).
          const depth = reach.div(length(direction))
          const mid = mix(u.lampFilm, vec3(tex.mul(depth), depth), 0.5)
          const at = mid.xy.div(max(0.001, mid.z))
          const blocker = unpackViewZ(u.viewZ.sample(at).level(0))
          const visible = mid.z.greaterThan(0).and(all(lessThan(abs(at.sub(0.5)), vec2(0.5))))
          const blocked = visible
            .and(blocker.greaterThan(min(depth, u.lampFilm.z).add(0.03)))
            .and(blocker.lessThan(mid.z.sub(0.03)))
          const beam = min(8, cone.mul(u.lampPower).mul(hg).div(d2))
          light.assign(vec3(1, 0.902, 0.716).mul(select(blocked, float(0), beam)))
        })
        extinction.assign(0.014)
      })
      const bed = u.hollows.sample(vec2(p.x, p.z.negate()).sub(u.bedCentre.xz).div(128).add(0.5))
      const gap = max(0, p.y.sub(u.bedCentre.y.add(dot(bed.rg, vec2(256, 1)).sub(128))))
      const adv = p.xz.add(u.windTime.mul(vec2(2.6, -0.77)))
      const bank = valueNoise(adv.mul(0.064).add(gap.mul(0.01)))
      const gust = float(0.5).add(float(0.5).mul(sin(u.windTime.mul(0.82).add(dot(p.xz, vec2(0.036, -0.013))))))
      const wisps = valueNoise(adv.mul(0.21).add(vec2(u.windTime.mul(0.32), gap.mul(0.34))))
      const density = smoothstep(0.37, 0.76, bank.mul(0.71).add(wisps.mul(0.29)))
      const pool = float(0)
        .add(float(0.12).add(bed.b.mul(0.88)).mul(exp(gap.mul(-0.46))).mul(float(0.016).add(u.weather.x.mul(0.037))).mul(density))
        .add(bed.a.mul(exp(gap.mul(-1.4))).mul(gust).mul(wisps).mul(0.023))
        .add(density.mul(0.003).mul(u.weather.x))
        .toVar()
      const fill = mix(vec3(0.51, 0.68, 0.91), vec3(0.038, 0.08, 0.17), max(u.night, u.weather.y.negate().mul(0.63)))
      light.assign(light.mul(extinction).add(pool.mul(fill).mul(float(0.74).add(sunlight.mul(0.36)))).div(extinction.add(pool)))
      extinction.addAssign(pool)
      const stepT = exp(stride.mul(extinction).negate())
      fog.addAssign(tr.mul(float(1).sub(stepT)).mul(light))
      tr.mulAssign(stepT)
    })

    // Highlights scatter through the shared HDR bloom (src/gpu/bloom.js).
    return vec4(fog, tr)
  })()
}

function lensPowder(u, tex, clip, ratio, col) {
  // Snow adheres to the outside of the lens. Keep the centre clean,
  // then let the larger clumps slip down as the finer spray melts.
  const snow = select(tex.x.lessThan(0.5), u.powder.x, u.powder.y)
  If(snow.greaterThan(0.006).and(abs(clip.x).greaterThan(0.49)), () => {
    const edge = smoothstep(0.49, 1.05, abs(clip.x))
    const drift = u.powder.z.mul(u.powder.z).mul(0.052)
    const at = tex.sub(vec2(0, drift)).mul(ratio)
    const dust = hash2(floor(at.mul(480)))
    const flakes = hash2(floor(at.mul(125)))
    const ice = mix(vec3(0.96, 0.985, 1), vec3(0.36, 0.46, 0.64), u.night)
    const cover = float(0).toVar()
    for (const size of [13, 43]) {
      const grid = at.mul(size)
      const cell = floor(grid)
      const seed = hash2(cell.mul(vec2(3.7, 17.1)))
      const centre = vec2(hash2(cell), hash2(cell.yx.add(4.7))).mul(0.56).add(0.22)
      const q = fract(grid).sub(centre)
      const radius = length(q.mul(vec2(1.23, 0.87))).add(dust.mul(0.1)).add(flakes.mul(0.105))
      const clump = float(1).sub(smoothstep(0.068, 0.39, radius)).mul(dust.mul(0.58).add(0.66))
      cover.addAssign(clump.mul(smoothstep(0.55, 0.84, seed)))
    }
    const haze = dust.mul(0.13).mul(edge)
    const weight = min(0.88, cover.mul(2.4).add(haze).mul(edge).mul(snow).mul(tex.y.add(0.52)))
    const shade = vec3(0.28, 0.4, 0.59).mul(float(1).sub(u.night.mul(0.66)))
    col.assign(mix(col, mix(shade, ice, smoothstep(0.12, 0.72, cover)), weight))
  })
}

// Normal blending over transparent black stores premultiplied colour. Opaque
// distance says nothing about how much sky a snowflake or mist has covered.
// Alpha-to-coverage cut-outs write their sharpened alpha into every covered
// sample, so the resolved alpha under-counts them; the view-Z coverage of
// opaque owners is the floor (src/gpu/cutout.js).
function filmSample(u, st, scene = u.frame.sample(st), owned = viewZCoverage(u.viewZ.sample(st))) {
  return scene.rgb.add(u.skyFrame.sample(st).rgb.mul(max(scene.a, owned).oneMinus()))
}

// The same for a pass that takes many samples: the sky is read only where it shows.
function filmTap(u, st, packed) {
  const scene = u.frame.sample(st).toVar()
  const behind = max(scene.a, viewZCoverage(packed)).oneMinus().toVar()
  If(behind.greaterThan(0), () => {
    scene.rgb.addAssign(u.skyFrame.sample(st).rgb.mul(behind))
  })
  return scene.rgb
}

// The toy's own reach from its centre: half a ski, plus a tilt.
const TOY_REACH = 1.55

// A fixed screen ellipse loses the tip on a close side view and
// protects too much scenery in a wide shot. Convert the radial offset
// back to scene units and track only the toy's depth band.
function toyMask(u, d, dist, reach) {
  const extent = max(length(dist).mul(d).div(u.focal), abs(d.sub(u.focusDepth)))
  return smoothstep(reach, reach + 0.52, extent).oneMinus()
}

// Signed circle of confusion of the alpine lens, in drawing-buffer pixels.
function lensCoC(u, d, st) {
  const offset = st.sub(u.subject).mul(vec2(u.aspect, 1))
  const { fieldCurve, ahead } = u
  return miniatureCoC(d, u.focusDepth, u.aperture, u.resolution, offset, { fieldCurve, ahead }).mul(
    toyMask(u, d, offset, FOCUS_MARGIN).mul(u.tracking).oneMinus(),
  )
}

// Exposure comes from the meter; vignette, curve and grade from the shared
// picture stage (src/gpu/picture.js). Fjordrush switches its grade on per frame.
// The scene and sky targets are scene-linear RGBA16F: nothing clips before
// the curve.
function shutterFragment(u, freeride, picture = PICTURES.main) {
  return Fn(() => {
    const tex = uv()
    const clip = tex.mul(2).sub(1)
    const ratio = vec2(u.aspect, 1)
    // Packed linear view-Z colour (0 = sky/background). Never sample DepthTexture.
    const viewZ = unpackViewZ(u.viewZ.sample(tex))
    const scene = u.frame.sample(tex)
    const col = filmSample(u, tex, scene).toVar()
    const d = filmDepth(u, viewZ)
    const seed = hash2(screenCoordinate.xy)
    const angle = float(6.28318).mul(seed)
    const disk = vec2(cos(angle), sin(angle)).toVar()
    const spin = mat2(-0.737369, 0.67549, -0.67549, -0.737369)
    const then = u.backProject.mul(vec4(tex.mul(d), d, 1))
    const travel = then.xy.div(max(then.z, 0.001)).sub(tex)
    const dist = tex.sub(u.subject).mul(ratio)
    const mask = toyMask(u, d, dist, TOY_REACH).mul(u.tracking)
    const feather = smoothstep(0.07, 1, length(clip))
    const path = travel.mul(feather).mul(mask.oneMinus()).mul(u.resolution).mul(u.exposure).toVar()
    const edge = u.tunnel.mul(smoothstep(0.58, 1.12, length(clip))).mul(float(1).sub(mask)).mul(float(1).sub(smoothstep(10, 48, d)))
    const stretch = edge.mul(min(4, u.resolution.y.mul(0.0037)))
    path.subAssign(clip.mul(ratio).mul(stretch.div(max(0.5, length(clip.mul(ratio))))))
    const pixels = length(path)
    const coc = abs(u.lensCoC(d, tex)).toVar()

    // Preserve the toy's painted edges without amplifying motion trails.
    If(u.quality.greaterThan(1.5).and(coc.lessThan(0.47)).and(pixels.lessThan(0.46)), () => {
      col.assign(col.add(focusDetail(u.frame, tex, scene, u.resolution, u.detail)).max(0))
    })
    // Depth of field: the gathered near and far layers (src/gpu/bokeh.js).
    If(u.aperture.greaterThan(0), () => {
      col.assign(u.focused(col, tex))
    })
    // The camera moves behind an open shutter: average the focused picture.
    // A streak shorter than the blur already there would not show.
    If(pixels.greaterThan(max(0.46, coc.mul(0.8))), () => {
      const layers = u.focusedLayers(tex)
      const count = select(u.quality.greaterThan(1.5), int(14), select(u.quality.greaterThan(0.5), int(6), int(4)))
      const motion = path.mul(min(1, float(15).min(u.resolution.y.mul(0.016)).add(stretch).div(max(0.01, pixels))))
      // Distant ridges and sky share a layer. Rejecting their depth
      // differences leaves a sharp cutout around a mountain in motion.
      // Always keep occlusion in front of and around the focal plane.
      const farLayer = u.focusDepth.mul(2.4).add(FOCUS_MARGIN)
      const nearLayer = u.focusDepth.mul(1.65).add(FOCUS_MARGIN)
      const blur = smoothstep(0.5, 1.5, coc)
      const total = float(1).toVar()
      Loop({ start: int(1), end: int(15), type: 'int', condition: '<' }, ({ i }) => {
        If(i.greaterThan(count), () => {
          Break()
        })
        const t = float(i).sub(seed).div(float(count))
        const sign = select(float(i).mod(2).equal(0), float(-0.82), float(1))
        const p = tex.add(motion.mul(sign).mul(t).div(u.resolution))
        const packed = u.viewZ.sample(p).toVar()
        const sampleD = filmDepth(u, unpackViewZ(packed)).toVar()
        const gap = d.sub(sampleD)
        const guard = float(1).sub(smoothstep(nearLayer, farLayer, sampleD))
        const reject = mix(abs(gap), max(0, gap).mul(guard), blur)
        const w = float(1)
          .sub(t.mul(0.29))
          .mul(float(1).sub(smoothstep(0.04, 0.28, reject.div(d))))
          .toVar()
        const tap = filmTap(u, p, packed).toVar()
        If(u.aperture.greaterThan(0), () => {
          tap.assign(u.focusedTap(tap, p, sampleD, layers))
        })
        col.addAssign(tap.mul(w))
        total.addAssign(w)
      })
      col.divAssign(total)
    })

    If(u.quality.greaterThan(0.5), () => {
      // Simplified AO + mist composite (full shutter.glsl AO loop reduced).
      // Screen AO (src/gpu/screen-ao.js) replaces it in the lit pass.
      If(d.lessThan(36).and(u.screenAO.not()), () => {
        const ao = float(0).toVar()
        const n = select(u.quality.greaterThan(1.5), int(6), int(3))
        Loop({ start: int(0), end: int(6), type: 'int', condition: '<' }, ({ i }) => {
          If(i.greaterThanEqual(n), () => {
            Break()
          })
          const radius = float(0.047).add(float(0.37).mul(float(i).add(seed)).div(float(n)))
          disk.assign(spin.mul(disk))
          const delta = disk.mul(radius).mul(u.focal).div(ratio).div(d)
          const aView = unpackViewZ(u.viewZ.sample(tex.add(delta)))
          const bView = unpackViewZ(u.viewZ.sample(tex.sub(delta)))
          const h = d.sub(
            vec2(filmDepth(u, aView), filmDepth(u, bView)),
          )
          const w = float(1).sub(smoothstep(radius.mul(0.72), radius.mul(2.2), abs(h)))
          const curvature = dot(w, h).sub(radius.mul(0.08))
          ao.addAssign(smoothstep(0, radius.mul(0.67), curvature))
        })
        col.mulAssign(float(1).sub(vec3(0.31, 0.285, 0.23).mul(ao.div(float(n))).mul(float(1).sub(smoothstep(17, 36, d)))))
      })
      // mistSize is vec2 — reciprocal is already texel size in UV.
      const e = float(1).div(u.mistSize)
      const air = u.mist.sample(tex).mul(0.4).toVar()
      air.addAssign(
        u.mist
          .sample(tex.add(e))
          .add(u.mist.sample(tex.sub(e)))
          .add(u.mist.sample(tex.add(vec2(e.x.negate(), e.y))))
          .add(u.mist.sample(tex.add(vec2(e.x, e.y.negate()))))
          .mul(0.15),
      )
      col.assign(col.mul(air.a).add(air.rgb))
      If(
        u.night
          .lessThan(0.5)
          .and(u.sunUV.z.greaterThan(0.5))
          .and(all(lessThan(abs(u.sunUV.xy.sub(0.5)), vec2(0.5)))),
        () => {
          // Packed view-Z: 0 = sky. Soft corona only when the sun sits on background.
          const sun = select(unpackViewZ(u.viewZ.sample(u.sunUV.xy)).lessThan(0.001), float(1), float(0)).mul(
            float(1).sub(smoothstep(float(0.42), float(0.72), u.weather.x)),
          )
          const xy = tex.sub(u.sunUV.xy).mul(ratio)
          const ghost = tex.sub(0.5).add(u.sunUV.xy.sub(0.5).mul(0.64)).mul(ratio)
          // Ghost is a camera flare opposite the disc. Keep it off snow/props
          // (Mac baseline cyan blob on fri mid-run snow).
          const skyPx = select(viewZ.lessThan(0.001), scene.a.oneMinus(), float(0))
          col.addAssign(
            sun.mul(
              vec3(0.33, 0.213, 0.09)
                .mul(exp(length(xy).mul(-19)))
                .mul(skyPx)
                .add(vec3(0.014, 0.052, 0.042).mul(exp(dot(ghost, ghost).mul(-310))).mul(skyPx)),
            ),
          )
        },
      )
      // Threshold-free HDR bloom (src/gpu/bloom.js), energy-conserving mix.
      If(u.bloom.greaterThan(0), () => {
        col.assign(mix(col, u.bloomMap(tex), u.bloom))
      })
      col.mulAssign(u.meterGain)
      // Film UV starts at the top. The snow fan rises from the ski edges.
      const spray = select(tex.x.lessThan(0.5), u.edgeSpray.x, u.edgeSpray.y)
      If(spray.greaterThan(0.005).and(abs(clip.x).greaterThan(0.6)).and(tex.y.greaterThan(0.38)), () => {
        const t = u.edgeSpray.z
        const lift = t.mul(float(0.75).sub(t.mul(0.47)))
        const height = tex.y.oneMinus().sub(lift)
        const fan = smoothstep(0.6, 0.97, abs(clip.x)).mul(smoothstep(0.04, 0.32, height).oneMinus())
        // Advect a stable grain pattern up and out. The coarser clumps
        // travel with the fan while the fine ice catches the light.
        const p = vec2(tex.x.sub(0.5).mul(u.aspect).mul(float(1).sub(t.mul(0.21))), height)
        const cell = p.mul(68)
        const id = floor(cell).add(u.edgeSpray.w)
        const seed = hash2(id.mul(vec2(3.7, 17.1)))
        const q = fract(cell).sub(vec2(seed, hash2(id.yx)).mul(0.6).add(0.2))
        const flakes = smoothstep(0.03, 0.32, length(q)).oneMinus().mul(seed)
        const grains = hash12(p.mul(410).add(u.edgeSpray.w)).mul(0.69).add(flakes).add(0.08)
        const ice = mix(vec3(0.94, 0.98, 1), vec3(0.34, 0.46, 0.63), u.night)
        col.assign(mix(col, ice, spray.mul(fan).mul(min(1, grains))))
      })
      if (freeride) lensPowder(u, tex, clip, ratio, col)
      If(u.splash.greaterThan(0.005).and(length(clip).greaterThan(0.68)), () => {
        const beadUV = tex.mul(ratio).mul(13)
        const id = floor(beadUV)
        const rand = hash2(id)
        const q = fract(beadUV).sub(0.5).toVar()
        q.y.addAssign(float(0.07).mul(sin(u.clock.mul(1.2).add(rand.mul(36)))))
        const bead = float(1).sub(smoothstep(0.024, 0.165, length(q).mul(float(0.89).add(sin(q.x.mul(24)).mul(0.16)))))
        const alpha = smoothstep(0.82, 0.998, rand).mul(bead).mul(u.splash).mul(smoothstep(0.68, 1.18, length(clip)))
        const refracted = filmSample(u, tex.sub(q.mul(0.044)))
        col.assign(mix(col, refracted.add(float(0.27).mul(float(1).sub(q.y.mul(4)))), alpha))
      })
    })

    // One display transform for every mode and tier (src/gpu/picture.js).
    col.assign(displayTransform(col, tex, picture, { grade: false }))
    If(u.fjordFilm, () => {
      col.assign(fjordGrade(col, tex))
    })
    // Readable core LAST — after gain/tonemap/vignette so clear-day wash cannot erase it.
    // Only on sky: an ungated sticker painted the gondola roof and ignored occlusion.
    // No dark iris: the surround stays brighter and warmer than the nearby sky.
    If(
      u.night
        .lessThan(0.5)
        .and(u.sunUV.z.greaterThan(0.5))
        .and(all(greaterThan(u.sunUV.xy, vec2(0.02))))
        .and(all(lessThan(u.sunUV.xy, vec2(0.98))))
        .and(unpackViewZ(u.viewZ.sample(u.sunUV.xy)).lessThan(0.001))
        .and(viewZ.lessThan(0.001)),
      () => {
        const discClear = scene.a.oneMinus().mul(float(1).sub(smoothstep(float(0.42), float(0.72), u.weather.x)))
        const dSun = length(tex.sub(u.sunUV.xy).mul(vec2(u.aspect, 1)))
        const core = float(1).sub(smoothstep(float(0.01), float(0.017), dSun))
        const halo = exp(dSun.mul(-48)).mul(float(1).sub(core))
        // Ski film drops a core mixed above 1, so the readable cream stays in display range.
        col.assign(mix(col, vec3(0.99, 0.90, 0.68), core.mul(discClear)))
        col.addAssign(vec3(0.18, 0.10, 0.03).mul(halo).mul(discClear))
      },
    )
    return vec4(col, 1)
  })()
}

// Quality and ultra resolve 4× MSAA in the scene target. Ytelse keeps its
// single-sample target (and the canvas MSAA of its direct path).
export const lensSamples = (tier, renderer) => (tier > 0 ? viewZSamples(renderer, 4) : 0)

export { cameraCut }

export function makeLens(renderer, mobile, terrain, freeride = false) {
  const spray = makeEdgeSpray()
  const size = new T.Vector2()
  // One draw fills colour and packed linear view-Z (MRT, see view-z-mrt.js).
  // Internal depth only. Do NOT attach an explicit Float DepthTexture here:
  // that washed vannsklie to fog-void (Mac e9fe582), and post passes never
  // sample depth (Metal LOM-29). *Atmosphere mats never draw into this RT.
  // MSAA keeps that depth private too; the resolve averages both colour
  // attachments, so a silhouette texel holds a blend of the two distances.
  const scenes = new Map()
  const hdr = hdrType(renderer)
  function sceneTarget(samples) {
    let pass = scenes.get(samples)
    if (!pass) {
      // Scene-linear RGBA16F colour: highlights above 1 reach the curve and the bloom.
      pass = makeViewZTarget({ colour: 'lensScene', viewZ: 'lensViewZ', samples, type: hdr })
      if (samples) {
        // Nothing reads the multisampled depth after the pass.
        pass.target.resolveDepthBuffer = false
        // Store it all the same: with false, three makes it a transient
        // (memoryless) attachment, and on an iPhone 16 Pro Max (iOS 27.2.1)
        // that failed the Metal job and ended WebKit's GPU process.
        pass.target.storeMultisampledDepthBuffer = true
      }
      scenes.set(samples, pass)
    }
    return pass
  }
  let scenePass = sceneTarget(0)
  // Depthless atmosphere capture — *Atmosphere pipelines omit depthStencil (LOM-29).
  const skyTarget = new T.RenderTarget(1, 1, {
    type: hdr,
    depthBuffer: false,
    stencilBuffer: false,
  })
  skyTarget.texture.name = 'lensAtmosphere'
  // In-scatter stays 8-bit, as before: the march can emit non-finite values
  // that unorm storage flushes to zero (a float target turned them black).
  const fog = new T.RenderTarget(1, 1, { depthBuffer: false })
  const view = new T.Matrix4(),
    prev = new T.Matrix4(),
    focus = new T.Vector3(),
    sunWorld = new T.Vector3(),
    camFwd = new T.Vector3()
  const bed = hollowMap(terrain)
  const clearScratch = new T.Color()

  // Cleared view-Z stand-in (0 = background) so warmCompile never samples a live map.
  const viewZPlaceholder = new T.DataTexture(new Float32Array([0]), 1, 1, T.RedFormat, T.FloatType)
  viewZPlaceholder.needsUpdate = true
  viewZPlaceholder.name = 'lensViewZPlaceholder'

  const u = {
    hollows: texture(bed.tex),
    bedCentre: uniform(bed.origin),
    windTime: uniform(0),
    fjordFilm: uniform(false, 'bool'),
    frame: texture(scenePass.colour),
    skyFrame: texture(skyTarget.texture),
    viewZ: texture(viewZPlaceholder),
    resolution: uniform(size),
    detail: uniform(0.18),
    subject: uniform(new T.Vector2()),
    backProject: uniform(new T.Matrix4()),
    exposure: uniform(0),
    tunnel: uniform(0),
    aspect: uniform(1),
    filmToWorld: uniform(new T.Matrix4()),
    far: uniform(5700),
    lampFilm: uniform(new T.Vector3()),
    lampPower: uniform(0),
    origin: uniform(new T.Vector3()),
    source: uniform(new T.Vector3()),
    axis: uniform(new T.Vector3()),
    weather: uniform(new T.Vector3()),
    night: uniform(0),
    quality: uniform(0),
    sunTint: uniform(new T.Vector3()),
    mist: texture(fog.texture),
    mistSize: uniform(new T.Vector2(1, 1)),
    meterGain: float(1),
    bloom: uniform(0),
    bloomMap: (st) => vec3(0),
    focal: uniform(1),
    aperture: uniform(0),
    focusDepth: uniform(1),
    sunUV: uniform(new T.Vector3()),
    tracking: uniform(1),
    fieldCurve: uniform(0),
    ahead: uniform(0),
    splash: uniform(0),
    edgeSpray: uniform(new T.Vector4()),
    powder: uniform(new T.Vector3()),
    clock: uniform(0),
    screenAO: uniform(false, 'bool'),
  }
  u.lensCoC = (d, st) => lensCoC(u, d, st)
  const bokeh = makeBokeh(renderer, {
    scene: (st) => filmSample(u, st),
    distance: (st) => filmDistance(u.viewZ.sample(st), u.far),
    read: (st) => {
      const packed = u.viewZ.sample(st).toVar()
      return [filmTap(u, st, packed), filmDistance(packed, u.far)]
    },
    coc: u.lensCoC,
    name: 'lensBokeh',
  })
  u.focused = bokeh.resolve
  u.focusedTap = bokeh.tap
  u.focusedLayers = bokeh.layers

  // Average-luminance auto exposure over the HDR composite (picture.js).
  const meter = makeExposureMeter(renderer, (st) => filmSample(u, st), { name: 'lensAdapt' })
  u.meterGain = meter.gain
  // Threshold-free HDR bloom over the same composite (kvalitet/ultra).
  const bloom = makeBloom(renderer, (st) => filmSample(u, st), { name: 'lensBloom' })
  u.bloomMap = bloom.sample
  const picture = PICTURES.main
  const meterParams = { ...picture.meter }
  // Compose colour conversion with the shutter. Rendering an intermediate
  // full-screen quad here would resolve the canvas twice per frame.
  const film = new T.RenderPipeline(renderer, shutterFragment(u, freeride))
  const air = makeShaderQuad({ fragmentNode: shaftsFragment(u) })
  air.material.name = 'lensShafts'

  // Ambient occlusion for the next frame's indirect light, estimated from
  // this target's view-Z. Installed into the renderer context only on tiers
  // that use it, so ytelse shaders are unchanged.
  let ao = null,
    removeAO = null,
    aoFrame = false
  const aoView = new T.Matrix4(),
    aoProjection = new T.Matrix4()
  let features = renderFeatures(0)
  let cutouts = 'test'
  let last = -1,
    quality = -1,
    light
  if (renderer.info) renderer.info.autoReset = false

  function captureSceneAndViewZ(scene, camera) {
    const background = scene.background
    const prevAutoClear = renderer.autoClear
    const hadClearColor = typeof renderer.getClearColor === 'function'
    const prevAlpha = hadClearColor && typeof renderer.getClearAlpha === 'function' ? renderer.getClearAlpha() : 1
    if (hadClearColor) renderer.getClearColor(clearScratch)
    try {
      // Background was captured with the sky. Keep colour coverage and the
      // distance sentinel at zero until the corresponding draw covers them.
      scene.background = null
      if (typeof renderer.setClearColor === 'function') renderer.setClearColor(0x000000, 0)
      renderer.autoClear = true
      withCutoutCoverage(cutouts, () => scenePass.render(renderer, scene, camera))
      u.frame.value = scenePass.colour
      u.viewZ.value = scenePass.viewZ
    } finally {
      scene.background = background
      renderer.autoClear = prevAutoClear
      if (hadClearColor && typeof renderer.setClearColor === 'function') {
        renderer.setClearColor(clearScratch, prevAlpha)
      }
    }
  }

  function updateSunUV(camera, sky) {
    // sunUV.z = visibility flag. QuadMesh default UVs have y=0 at the TOP of the
    // film (flipY=false) — NDC y=+1 (top) maps to uv.y≈0. Forcing uv.y=0.8 put the
    // hard disc on downhill snow (Mac 2178089).
    if (sky.night.value > 0.5 || sky.weather.value.x > 0.72) {
      u.sunUV.value.set(0.5, 0.18, 0)
      return
    }
    // lookAt / rotateZ leave matrixWorld stale until the next render.
    camera.updateMatrixWorld()
    camera.getWorldDirection(camFwd)
    const facing = sky.solar.value.dot(camFwd) > 0.02
    sunWorld.copy(camera.position).addScaledVector(sky.solar.value, 3000).project(camera)
    // NDC → QuadMesh UV (y flipped vs typical bottom-origin screen space).
    const sx = sunWorld.x * 0.5 + 0.5
    const sy = 0.5 - sunWorld.y * 0.5
    const inNdc = Math.abs(sunWorld.x) < 1.02 && Math.abs(sunWorld.y) < 1.02 && sunWorld.z > -1 && sunWorld.z < 1
    if (!facing || !inNdc || sx < 0.02 || sx > 0.98 || sy < 0.02 || sy > 0.98) {
      u.sunUV.value.set(sx, sy, 0)
      return
    }
    u.sunUV.value.set(sx, sy, 1)
  }

  return (scene, camera, subject, now, intensity, options) => {
    const { tier, lamp, sun, sky, macro, splash, clock } = options
    const snow = options.snowHit
    if (snow) u.powder.value.set(snow.left, snow.right, snow.age)
    else u.powder.value.set(0, 0, 0)
    const sprayVal = spray(tier && !options.paused ? options.sprayRider : null, clock, options.firstPerson, options.sprayFrames)
    u.edgeSpray.value.set(sprayVal[0], sprayVal[1], sprayVal[2], sprayVal[3])

    const dt = now - last
    if (tier === 0 && intensity === 0 && !options.paused) {
      last = -1
      // The direct path has no sky composite. Draw the depthless dome first
      // in the current viewport (including each half of a Rush split), then
      // let the course cover it. Keep it out of later depth / mirror passes.
      primeDepthAttachment(renderer)
      // Same display curve in-material (fixed exposure): ytelse matches the lens tiers.
      withDirectPicture(renderer, 'main', () => withSkyDome(camera, () => renderer.render(scene, camera)))
      return
    }
    if (tier !== quality) {
      quality = tier
      u.viewZ.value = viewZPlaceholder
      const next = sceneTarget(lensSamples(tier, renderer))
      // Keep both targets cached (bound textures); setSize(1, 1) gives the
      // idle one's memory back.
      if (next !== scenePass) scenePass.target.setSize(1, 1)
      scenePass = next
      features = renderFeatures(tier, { mobile, search: pageSearch() })
      if (features.ao && !removeAO) {
        ao ??= makeScreenAO(renderer, { name: 'lensAO' })
        removeAO = installScreenAO(renderer, ao)
      } else if (!features.ao && removeAO) {
        removeAO()
        removeAO = null
      }
      u.screenAO.value = Boolean(features.ao)
      aoFrame = false
      cutouts = cutoutMode({ enabled: features.cutoutCoverage, samples: next.target.samples })
      if (renderer.domElement?.dataset) {
        renderer.domElement.dataset.lensSamples = String(next.target.samples)
        renderer.domElement.dataset.lensCutouts = cutouts
      }
      last = -1
    }
    renderer.getDrawingBufferSize(size)
    u.resolution.value.copy(size)
    u.detail.value = 0.18 * displayDetail(innerWidth, innerHeight, devicePixelRatio, size.x)
    const { target } = scenePass
    if (target.width !== size.x || target.height !== size.y) {
      u.viewZ.value = viewZPlaceholder
      target.setSize(size.x, size.y)
      aoFrame = false
    }
    // The target still holds the previous frame: estimate its AO first.
    // A camera cut leaves nothing to reproject from.
    if (aoFrame && cameraCut(aoView, camera)) aoFrame = false
    if (features.ao && aoFrame) ao.update(scenePass.viewZ, aoView, aoProjection, features.ao)
    else ao?.invalidate()
    if (skyTarget.width !== size.x || skyTarget.height !== size.y) skyTarget.setSize(size.x, size.y)
    if (typeof renderer.initRenderTarget === 'function') renderer.initRenderTarget(skyTarget)
    // Allocate depth before the scene pipelines compile (Metal NodeMaterial_359).
    primeDepthAttachment(renderer, target)
    // Depthless sky only — ridges stay in the main depth pass (bright day sky).
    const skyCapture = beginDepthlessSkyCapture(scene, camera)
    try {
      renderer.setRenderTarget(skyTarget)
      renderer.render(scene, camera)
      u.skyFrame.value = skyTarget.texture
    } finally {
      endDepthlessSkyCapture(skyCapture)
    }
    camera.updateMatrixWorld()
    if (features.ao) ao.scope(() => captureSceneAndViewZ(scene, camera))
    else captureSceneAndViewZ(scene, camera)
    aoView.copy(camera.matrixWorldInverse)
    aoProjection.copy(camera.projectionMatrix)
    aoFrame = Boolean(features.ao)
    worldToFilm(camera, view)
    focus.copy(subject)
    focus.y += 0.58
    focus.applyMatrix4(camera.matrixWorldInverse)
    u.focusDepth.value = Math.max(camera.near, -focus.z)
    focus.applyMatrix4(camera.projectionMatrix)
    // QuadMesh flipY=false: NDC y=+1 (top) maps to uv.y≈0, same as sunUV.
    u.subject.value.set(focus.x * 0.5 + 0.5, 0.5 - focus.y * 0.5)
    u.tracking.value = options.firstPerson ? 0 : 1
    u.fieldCurve.value = options.fieldCurve ?? 0
    u.ahead.value = pullRoute(u.ahead.value, options.ahead ?? 0, last < 0 ? 0 : dt)
    u.aspect.value = camera.aspect
    u.focal.value = camera.projectionMatrix.elements[5] * 0.5
    u.aperture.value = tier || options.paused ? macro : 0
    // The chase dolly changes both focal length and subject distance.
    // Limit blur to f/4 on the miniature, yielding to the authored finish cut.
    if (tier && options.chaseFocus) {
      const limit = thinLensAperture(camera.fov, u.focusDepth.value * METRE * 1000, 4)
      u.aperture.value = T.MathUtils.lerp(macro, Math.min(macro, limit), options.chaseFocus)
    }
    u.quality.value = tier
    u.fjordFilm.value = !!options.fjordFilm
    u.splash.value = splash
    u.clock.value = clock
    u.exposure.value = last >= 0 && dt > 0 && dt < 0.09 ? intensity * Math.min(0.76, 0.009 / dt) : 0
    u.tunnel.value = u.exposure.value > 0 ? intensity * T.MathUtils.smoothstep(options.tunnelSpeed ?? 0, 13, 25) : 0
    u.far.value = camera.far
    u.filmToWorld.value.copy(view).invert()
    u.backProject.value.copy(u.filmToWorld.value).premultiply(prev)
    prev.copy(view)
    u.weather.value.copy(sky.weather.value)
    u.night.value = sky.night.value
    updateSunUV(camera, sky)
    if (tier) {
      bed.sample(camera.position.x, -camera.position.z)
      u.windTime.value = options.windTime
      const key = lamp.visible ? lamp : sun
      u.lampPower.value = lamp.visible ? lamp.intensity : 0
      if (lamp.visible) u.lampFilm.value.copy(lamp.position).applyMatrix4(view)
      u.origin.value.copy(camera.position)
      u.source.value.copy(key.position)
      if (lamp.visible) u.axis.value.subVectors(lamp.target.position, lamp.position).normalize()
      else u.axis.value.copy(sky.daylight.value)
      volumeSunTint(u.sunTint.value, sun)
      const ratio = tier === 2 ? 3 : 5
      fog.setSize(Math.ceil(size.x / ratio), Math.ceil(size.y / ratio))
      u.mist.value = fog.texture
      u.mistSize.value.set(fog.width, fog.height)
      renderer.setRenderTarget(fog)
      air.render(renderer)
      const adapt = last < 0 || light !== key || dt <= 0 ? 1 : 1 - Math.exp(-Math.min(dt, 0.1) * 3.4)
      light = key
      const m = picture.meter
      meterParams.key = T.MathUtils.lerp(m.key, m.nightKey, sky.night.value)
      meter.update(meterParams, adapt)
      u.bloom.value = features.bloom ? picture.bloom : 0
      if (features.bloom) bloom.render()
    } else u.bloom.value = 0
    last = options.paused ? -1 : now
    if (u.aperture.value > 0) {
      // The close shots (start, crash, replay) open the iris wider than a chase:
      // their larger discs need every sample, and little else moves in them.
      const taps = macro > 0.018 ? BOKEH_TAPS : BOKEH_TAPS_LIVE
      bokeh.render(blurLimit(u.aperture.value, size.x, size.y), taps[tier])
    }
    renderer.setRenderTarget(null)
    film.render()
  }
}
