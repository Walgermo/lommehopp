/**
 * Lightweight sim-vs-picture timing for benches / M5 load runs.
 * CPU wall clocks around known work buckets by default.
 *
 * When the renderer was created with `?gpuStamp=1` (r187 Timestamp Query),
 * call `attachGpuTimestamps(renderer)` once and `await resolveGpuPassFrame()`
 * after a frame to read backend render timestamps into `passTiming.gpuRenderMs`.
 */

export const passTiming = {
  simMs: 0,
  mirrorMs: 0,
  opaqueMs: 0,
  atmosphereMs: 0,
  pictureMs: 0,
  /** Sum of resolved GPU render timestamps (ms) when trackTimestamp is on. */
  gpuRenderMs: 0,
  /** Number of successful GPU timestamp resolves this session. */
  gpuResolves: 0,
  frames: 0,
}

/** @type {import('three/webgpu').WebGPURenderer | null} */
let timestampRenderer = null

export function resetPassTiming() {
  passTiming.simMs = 0
  passTiming.mirrorMs = 0
  passTiming.opaqueMs = 0
  passTiming.atmosphereMs = 0
  passTiming.pictureMs = 0
  passTiming.gpuRenderMs = 0
  passTiming.gpuResolves = 0
  passTiming.frames = 0
}

/**
 * Opt into r187 `resolveTimestampsAsync` for this renderer.
 * No-op when the backend did not enable trackTimestamp.
 *
 * @param {import('three/webgpu').WebGPURenderer | null | undefined} renderer
 */
export function attachGpuTimestamps(renderer) {
  timestampRenderer = renderer?.backend?.trackTimestamp ? renderer : null
  return Boolean(timestampRenderer)
}

/**
 * Resolve pending GPU render timestamps into `passTiming.gpuRenderMs`.
 * Returns the delta (ms) or null when timestamps are unavailable.
 */
export async function resolveGpuPassFrame() {
  if (!timestampRenderer?.resolveTimestampsAsync) return null
  try {
    const ms = await timestampRenderer.resolveTimestampsAsync('render')
    if (typeof ms === 'number' && Number.isFinite(ms)) {
      passTiming.gpuRenderMs += ms
      passTiming.gpuResolves++
      return ms
    }
  } catch {
    /* disjoint timer / unsupported — keep CPU buckets only */
  }
  return null
}

/** @param {'sim'|'mirror'|'opaque'|'atmosphere'|'picture'} bucket */
export function timePass(bucket, fn) {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now()
  try {
    return fn()
  } finally {
    const dt = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0
    switch (bucket) {
      case 'sim':
        passTiming.simMs += dt
        break
      case 'mirror':
        passTiming.mirrorMs += dt
        break
      case 'opaque':
        passTiming.opaqueMs += dt
        break
      case 'atmosphere':
        passTiming.atmosphereMs += dt
        break
      case 'picture':
        passTiming.pictureMs += dt
        break
      default: {
        const _exhaustive = bucket
        void _exhaustive
      }
    }
  }
}

export function endPassFrame() {
  passTiming.frames++
}

if (typeof window !== 'undefined') {
  window.__LOMMEHOPP_PASS__ = {
    stats: passTiming,
    reset: resetPassTiming,
    attachGpuTimestamps,
    resolveGpuPassFrame,
  }
}
