/**
 * Adaptive reflection capture policy (pond SSR opaque path first).
 *
 * Pure decision helpers + a small stateful scheduler: when to reuse the last
 * opaque colour+depth, how to scale the RT from coverage/roughness, and when
 * to invalidate. Inspired by Swash adaptive secondary work and the Lommehopp
 * render-pass audit — temporal stability first; never use permanent res cuts
 * or disabled reflections to “pass” benches.
 *
 * Water TSL / march kernels stay untouched (LOM-12 ownership).
 */

export const reflectionPolicyStats = {
  decisions: 0,
  captures: 0,
  reuses: 0,
  invalidations: 0,
  lastReason: '',
}

export function resetReflectionPolicyStats() {
  reflectionPolicyStats.decisions = 0
  reflectionPolicyStats.captures = 0
  reflectionPolicyStats.reuses = 0
  reflectionPolicyStats.invalidations = 0
  reflectionPolicyStats.lastReason = ''
}

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x))

/** Degrees → radians. */
const DEG = Math.PI / 180

/** Motion thresholds from the adaptive-reflection audit (starting values). */
export const INVALIDATION = Object.freeze({
  movePerFrame: 0.35,
  moveSinceCapture: 2.5,
  anglePerFrame: 2.5 * DEG,
  angleSinceCapture: 8 * DEG,
  weightEdge: 0.05,
})

/**
 * Tier base for opaque RT scale (matches current pond SSR defaults).
 * @param {number} tier 0 lav · 1 kvalitet · 2 ultra
 */
export function tierOpaqueBase(tier) {
  // Kvalitet was 0.55 — blocky depth sheared the soft-occlude cut into a pool seam.
  // Native scale keeps mountain/sky silhouettes from stair-stepping on Mac kvalitet.
  if (tier >= 2) return 1
  if (tier > 0) return 1
  return 0
}

/**
 * Roughness proxy for pond from run state (no GPU foam readback).
 * Higher → more temporal reuse / slightly lower RT (still within mild caps).
 * @param {object|null|undefined} run
 */
export function pondRoughnessProxy(run) {
  if (!run || !run.tick) return 0.28
  let r = 0.22
  if (run.phase === 'water' || run.phase === 'splash') {
    r += 0.32 + 0.18 * clamp(run.danger || 0, 0, 1)
  }
  if (run.crash) r += 0.3
  if (run.v > 0) r += Math.min(0.22, run.v / 45)
  return clamp(r, 0, 1)
}

/**
 * Estimate pond plane screen coverage from four world corners in NDC.
 * Returns 0…1 (fraction of the film gate covered by the pond AABB).
 *
 * @param {import('three').Camera} camera
 * @param {ReadonlyArray<readonly [number, number, number]>} [corners]
 */
export function estimatePondCoverage(camera, corners) {
  if (!camera?.projectionMatrix || !camera?.matrixWorldInverse) return 0.5
  const list =
    corners ??
    (() => {
      // Match src/pond/water.js plane: x ±(HALF_WIDTH+0.16), z −ENTRY…−EXIT, y≈0.
      const hx = 10.16
      return [
        [-hx, 0, -54],
        [hx, 0, -54],
        [-hx, 0, -174],
        [hx, 0, -174],
      ]
    })()

  camera.updateMatrixWorld?.(true)
  const e = camera.projectionMatrix.elements
  const m = camera.matrixWorldInverse.elements
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity,
    any = false

  for (const [wx, wy, wz] of list) {
    const vx = m[0] * wx + m[4] * wy + m[8] * wz + m[12]
    const vy = m[1] * wx + m[5] * wy + m[9] * wz + m[13]
    const vz = m[2] * wx + m[6] * wy + m[10] * wz + m[14]
    const vw = m[3] * wx + m[7] * wy + m[11] * wz + m[15]
    const cx = e[0] * vx + e[4] * vy + e[8] * vz + e[12] * vw
    const cy = e[1] * vx + e[5] * vy + e[9] * vz + e[13] * vw
    const cw = e[3] * vx + e[7] * vy + e[11] * vz + e[15] * vw
    if (!(cw > 1e-4)) continue
    const ndcX = cx / cw
    const ndcY = cy / cw
    any = true
    minX = Math.min(minX, ndcX)
    maxX = Math.max(maxX, ndcX)
    minY = Math.min(minY, ndcY)
    maxY = Math.max(maxY, ndcY)
  }
  if (!any) return 0

  const x0 = clamp(minX, -1, 1)
  const x1 = clamp(maxX, -1, 1)
  const y0 = clamp(minY, -1, 1)
  const y1 = clamp(maxY, -1, 1)
  const area = Math.max(0, x1 - x0) * Math.max(0, y1 - y0)
  // Full film gate is 2×2 in NDC.
  return clamp(area / 4, 0, 1)
}

/**
 * Opaque RT scale. Mild coverage/roughness modulation — tier floors stay the
 * quality floor at full coverage / calm water (no regression-hiding cuts).
 *
 * @param {{ tier: number, coverage: number, roughness: number, weight: number }} p
 */
export function opaqueScale({ tier, coverage, roughness, weight }) {
  const base = tierOpaqueBase(tier)
  if (!(base > 0) || !(weight > 0)) return 0
  const coverageFactor = clamp(0.88 + 0.12 * clamp(coverage, 0, 1), 0.88, 1)
  const roughnessFactor = clamp(0.92 + 0.08 * (1 - clamp(roughness, 0, 1)), 0.92, 1)
  const w = clamp(weight, 0.2, 1)
  const scale = base * coverageFactor * roughnessFactor * (0.94 + 0.06 * w)
  const ceiling = 1
  return clamp(scale, Math.min(0.72, base * 0.82), ceiling)
}

/**
 * Min seconds between opaque captures when calm enough to reuse.
 * @param {{ tier: number, roughness: number, motionHigh: boolean }} p
 */
export function reuseIntervalSeconds({ tier, roughness, motionHigh }) {
  if (motionHigh || tier <= 0) return 0
  if (tier >= 2) return roughness > 0.5 ? 1 / 60 : 0
  if (roughness > 0.55) return 2 / 60
  if (roughness > 0.35) return 1 / 60
  return 1 / 60
}

/**
 * @param {import('three').Camera} camera
 * @returns {{ x: number, y: number, z: number, yaw: number, pitch: number }}
 */
export function cameraPose(camera) {
  const p = camera.position
  const e = camera.rotation
  return { x: p.x, y: p.y, z: p.z, yaw: e.y, pitch: e.x }
}

function poseDelta(a, b) {
  if (!a || !b) return { move: Infinity, angle: Infinity }
  const move = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
  let dyaw = a.yaw - b.yaw
  let dpitch = a.pitch - b.pitch
  while (dyaw > Math.PI) dyaw -= Math.PI * 2
  while (dyaw < -Math.PI) dyaw += Math.PI * 2
  const angle = Math.hypot(dyaw, dpitch)
  return { move, angle }
}

/**
 * Stateful pond SSR opaque scheduler.
 * @param {{ tier?: number }} [options]
 */
export function createReflectionPolicy({ tier = 1 } = {}) {
  let dirty = true
  let lastCaptureTime = -Infinity
  let lastPose = null
  let lastWeight = 0
  let framePose = null

  function invalidate(reason = 'manual') {
    dirty = true
    reflectionPolicyStats.invalidations++
    reflectionPolicyStats.lastReason = reason
  }

  function reset() {
    dirty = true
    lastCaptureTime = -Infinity
    lastPose = null
    lastWeight = 0
    framePose = null
  }

  /**
   * @param {object} input
   * @param {number} input.time
   * @param {import('three').Camera} input.camera
   * @param {number} input.weight
   * @param {object|null} [input.run]
   * @param {number} [input.coverage]
   * @param {number} [input.roughness]
   */
  function decide(input) {
    reflectionPolicyStats.decisions++
    const weight = input.weight ?? 0
    const roughness = input.roughness ?? pondRoughnessProxy(input.run)
    const coverage =
      input.coverage ?? (input.camera ? estimatePondCoverage(input.camera) : 0.5)
    const scale = opaqueScale({ tier, coverage, roughness, weight })

    if (!(weight > 0) || !(scale > 0)) {
      reflectionPolicyStats.lastReason = 'weight'
      return { capture: false, reuse: false, scale: 0, reason: 'weight' }
    }

    const pose = cameraPose(input.camera)
    const sinceLast = poseDelta(pose, lastPose)
    const sinceFrame = poseDelta(pose, framePose)
    framePose = pose

    const edge = INVALIDATION.weightEdge
    if ((lastWeight <= edge && weight > edge) || (lastWeight > edge && weight <= edge)) {
      invalidate('weight-edge')
    }
    lastWeight = weight

    const motionHigh =
      sinceFrame.move > INVALIDATION.movePerFrame ||
      sinceFrame.angle > INVALIDATION.anglePerFrame ||
      sinceLast.move > INVALIDATION.moveSinceCapture ||
      sinceLast.angle > INVALIDATION.angleSinceCapture

    const riderOnWater =
      input.run &&
      (input.run.phase === 'water' || input.run.phase === 'splash' || input.run.crash)
    // Near-field dynamics: prefer fresh opaque while the ski is on the bassin.
    if (riderOnWater && (sinceLast.move > 0.12 || sinceLast.angle > 1.2 * DEG)) {
      dirty = true
      reflectionPolicyStats.lastReason = 'rider'
    }

    const interval = reuseIntervalSeconds({
      tier,
      roughness,
      motionHigh: motionHigh || Boolean(riderOnWater && dirty),
    })
    const age = input.time - lastCaptureTime
    const needCapture =
      dirty ||
      !lastPose ||
      motionHigh ||
      (riderOnWater && interval <= 0) ||
      interval <= 0 ||
      !(age < interval) ||
      lastCaptureTime === -Infinity

    if (needCapture) {
      let reason = 'interval'
      if (dirty) reason = reflectionPolicyStats.lastReason || 'dirty'
      else if (motionHigh) reason = 'motion'
      else if (riderOnWater) reason = 'rider'
      reflectionPolicyStats.lastReason = reason
      return {
        capture: true,
        reuse: false,
        scale,
        coverage,
        roughness,
        interval,
        reason,
      }
    }

    reflectionPolicyStats.reuses++
    reflectionPolicyStats.lastReason = 'reuse'
    return {
      capture: false,
      reuse: true,
      scale,
      coverage,
      roughness,
      interval,
      reason: 'reuse',
    }
  }

  function markCaptured(time, camera) {
    dirty = false
    lastCaptureTime = time
    lastPose = cameraPose(camera)
    reflectionPolicyStats.captures++
  }

  return {
    decide,
    invalidate,
    markCaptured,
    reset,
    get dirty() {
      return dirty
    },
  }
}

if (typeof window !== 'undefined') {
  window.__LOMMEHOPP_REFLECTION__ = {
    stats: reflectionPolicyStats,
    reset: resetReflectionPolicyStats,
  }
}
