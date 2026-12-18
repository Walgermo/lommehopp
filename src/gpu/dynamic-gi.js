import * as T from 'three/webgpu'
import {
  Fn,
  float,
  vec3,
  uniform,
  max as tslMax,
  min as tslMin,
  mix,
  smoothstep,
  dot,
  If,
} from 'three/tsl'
import { snowLight } from '../snowlight.js'

/**
 * Lightweight dynamic indirect for Lommehopp (LOM-16).
 *
 * Owns runtime lamp→snow secondary bounce + temporal patch reuse.
 * Does not own baked irradiance volumes / hemi fill / SSR (LOM-14/15/13).
 *
 * Technique: analytic 5-patch bounce (existing snowlight) + EMA temporal
 * accumulation. SSGI and whole-scene sparse irradiance are intentionally out.
 */

const PATCH_COUNT = 5

/** Henyey–Greenstein — matches shader-skills `volume.glsl` / snowlight.glsl. */
function phaseHG(mu, g) {
  const g2 = g.mul(g)
  const d = tslMax(float(1).add(g2).sub(g.mul(2).mul(mu)), 1e-6)
  // (1-g²) / (4π · d^1.5) ≡ (1-g²)·inversesqrt(d) / (4π·d)
  return float(1).sub(g2).div(d.mul(d.sqrt()).mul(12.5663706144))
}

/** Dual-lobe HG (forward + backscatter) — shader-skills `phaseDualHG`. */
function phaseDualHG(mu, gF, gB, w) {
  return mix(phaseHG(mu, gB), phaseHG(mu, gF), w)
}

/**
 * @param {import('three').SpotLight} lamp
 * @param {{ height: (x: number, s: number) => number, slope: (x: number, s: number) => [number, number] }} terrain
 * @param {{ temporal?: number }} [options]
 */
export function makeDynamicGi(lamp, terrain, { temporal = 0.28 } = {}) {
  const base = snowLight(lamp, terrain)
  const alpha = Math.min(1, Math.max(0.05, temporal))
  const smoothedPatches = Array.from({ length: PATCH_COUNT }, () => new T.Vector4())
  const smoothedNormals = Array.from({ length: PATCH_COUNT }, () => new T.Vector3(0, 1, 0))
  const live = base.uniforms.patchLight.value
  const liveN = base.uniforms.patchNormal.value

  const patchU = smoothedPatches.map((p) => uniform(p))
  const normalU = smoothedNormals.map((n) => uniform(n))
  const tintU = uniform(lamp.color)
  const sourceU = uniform(lamp.position)
  const axisU = uniform(base.uniforms.axis.value)
  const beamU = uniform(base.uniforms.beam.value)
  const enabledU = uniform(1)

  const stats = {
    aimMs: 0,
    aims: 0,
    activePatches: 0,
    temporal,
  }

  let warmed = false

  function syncUniforms() {
    for (let i = 0; i < PATCH_COUNT; i++) {
      patchU[i].value.copy(smoothedPatches[i])
      normalU[i].value.copy(smoothedNormals[i])
    }
    tintU.value = lamp.color
    sourceU.value = lamp.position
    axisU.value.copy(base.uniforms.axis.value)
    beamU.value.copy(base.uniforms.beam.value)
    enabledU.value = lamp.visible && lamp.intensity > 0 ? 1 : 0
  }

  function accumulate() {
    let active = 0
    for (let i = 0; i < PATCH_COUNT; i++) {
      const src = live[i]
      const dst = smoothedPatches[i]
      const nSrc = liveN[i]
      const nDst = smoothedNormals[i]
      if (!warmed) {
        dst.copy(src)
        nDst.copy(nSrc)
      } else {
        // Dead patches decay faster so movers / door-like light cuts don't ghost.
        const a = src.w > 0 ? alpha : Math.min(1, alpha * 2.4)
        dst.x += (src.x - dst.x) * a
        dst.y += (src.y - dst.y) * a
        dst.z += (src.z - dst.z) * a
        dst.w += (src.w - dst.w) * a
        nDst.x += (nSrc.x - nDst.x) * a
        nDst.y += (nSrc.y - nDst.y) * a
        nDst.z += (nSrc.z - nDst.z) * a
        if (nDst.lengthSq() > 1e-8) nDst.normalize()
      }
      if (dst.w > 1e-5) active++
    }
    warmed = true
    stats.activePatches = active
  }

  function aim() {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now()
    base.aim()
    accumulate()
    syncUniforms()
    const dt = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0
    stats.aimMs += dt
    stats.aims++
  }

  function resetStats() {
    stats.aimMs = 0
    stats.aims = 0
  }

  /** Analytic secondary bounce (snow albedo patches) — TSL float intensity. */
  const bounceIntensity = Fn(([p]) => {
    const sum = float(0).toVar()
    If(enabledU.greaterThan(0.5), () => {
      for (let i = 0; i < PATCH_COUNT; i++) {
        const spot = patchU[i]
        const n = normalU[i]
        If(spot.w.greaterThan(0), () => {
          const delta = p.sub(spot.xyz)
          const d2 = dot(delta, delta).add(0.24)
          const facing = tslMax(0, dot(delta, n)).mul(d2.sqrt().reciprocal())
          sum.addAssign(spot.w.mul(facing).div(d2))
        })
      }
    })
    return sum
  })

  /** Direct cone scatter (no shadow map) — TSL float intensity. */
  const scatterIntensity = Fn(([p, eyeRay]) => {
    const out = float(0).toVar()
    If(enabledU.greaterThan(0.5), () => {
      const ray = p.sub(sourceU)
      const d2 = tslMax(dot(ray, ray), 0.01)
      const dir = ray.mul(d2.sqrt().reciprocal())
      const cone = smoothstep(beamU.x, beamU.y, dot(axisU, dir))
      If(cone.greaterThan(0), () => {
        const q = d2.mul(beamU.z).mul(beamU.z)
        const edge = tslMax(0, float(1).sub(q.mul(q)))
        const mu = dot(eyeRay.negate(), dir)
        // Match snowlight.glsl lobe mix; dual-HG from shader-skills volume module.
        const phase = phaseDualHG(mu, float(0.66), float(-0.44), float(0.73))
        out.assign(phase.mul(beamU.w).mul(edge).mul(edge).mul(cone).div(d2))
      })
    })
    return out
  })

  /**
   * Diffuse RGB for spray / local receivers.
   * Materials (LOM-17) should weight bounce × albedo — not stack unbounded emissive.
   */
  const particleRadiance = Fn(([p, eyeRay]) => {
    const bounce = bounceIntensity(p)
    const scatter = scatterIntensity(p, eyeRay)
    const nightFill = vec3(0.22, 0.34, 0.55)
    const lit = tintU.mul(tslMin(4, bounce.mul(2.4).add(scatter.mul(0.018))))
    return nightFill.add(lit)
  })

  function bind() {
    base.bind()
  }

  const api = {
    uniforms: base.uniforms,
    patchUniforms: patchU,
    normalUniforms: normalU,
    tintUniform: tintU,
    enabledUniform: enabledU,
    aim,
    bind,
    bounceIntensity,
    scatterIntensity,
    particleRadiance,
    stats,
    resetStats,
    /** CPU sample of smoothed bounce (for benches / tests). */
    sampleBounceCpu(x, y, z) {
      let sum = 0
      for (let i = 0; i < PATCH_COUNT; i++) {
        const spot = smoothedPatches[i]
        if (spot.w <= 0) continue
        const dx = x - spot.x
        const dy = y - spot.y
        const dz = z - spot.z
        const d2 = dx * dx + dy * dy + dz * dz + 0.24
        const facing =
          Math.max(0, dx * smoothedNormals[i].x + dy * smoothedNormals[i].y + dz * smoothedNormals[i].z) /
          Math.sqrt(d2)
        sum += (spot.w * facing) / d2
      }
      return sum
    },
    getSmoothedPatches: () => smoothedPatches,
  }

  if (typeof window !== 'undefined') {
    window.__LOMMEHOPP_DYNAMIC_GI__ = {
      stats,
      reset: resetStats,
      sampleBounce: (x, y, z) => api.sampleBounceCpu(x, y, z),
    }
  }

  return api
}

/** Pure EMA helper for unit tests (plain number tuples [x,y,z,w]). */
export function emaPatch(dst, src, alpha, warmed) {
  if (!warmed) {
    dst[0] = src[0]
    dst[1] = src[1]
    dst[2] = src[2]
    dst[3] = src[3]
    return dst
  }
  const a = src[3] > 0 ? alpha : Math.min(1, alpha * 2.4)
  dst[0] += (src[0] - dst[0]) * a
  dst[1] += (src[1] - dst[1]) * a
  dst[2] += (src[2] - dst[2]) * a
  dst[3] += (src[3] - dst[3]) * a
  return dst
}
