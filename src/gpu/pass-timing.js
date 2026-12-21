import { GPUTimer } from 'three/webgpu'

/**
 * Lightweight sim-vs-picture timing for benches / M5 load runs.
 * CPU wall clocks around known work buckets by default.
 *
 * When the renderer was created with `?gpuStamp=1`, call
 * `attachGpuTimestamps(renderer)` once and `await resolveGpuPassFrame()` after
 * a frame to read the GPU time of that frame into `passTiming.gpuRenderMs`.
 *
 * r188 removed `trackTimestamp` and `resolveTimestampsAsync()`. GPU time now
 * comes from three's `GPUTimer`, run as one lap timer per renderer: each lap
 * ends the running measurement and starts the next, so a lap per frame gives
 * the GPU span of that frame's passes (first pass start to last pass end).
 * It needs the `timestamp-query` feature on WebGPU or
 * `EXT_disjoint_timer_query_webgl2` on WebGL; without them laps resolve to null.
 */

export const passTiming = {
  simMs: 0,
  mirrorMs: 0,
  opaqueMs: 0,
  atmosphereMs: 0,
  pictureMs: 0,
  /** Sum of resolved GPU frame times (ms) when `?gpuStamp=1` is on. */
  gpuRenderMs: 0,
  /** Number of successful GPU timestamp resolves this session. */
  gpuResolves: 0,
  frames: 0,
}

/** Renderers created with `?gpuStamp=1` (see createGameRenderer). */
const stamped = new WeakSet()
/** @type {WeakMap<object, { timer: GPUTimer, running: boolean }>} */
const laps = new WeakMap()

/** @type {import('three/webgpu').WebGPURenderer | null} */
let timestampRenderer = null

/**
 * Opt a renderer into GPU timing. createGameRenderer calls this for `?gpuStamp=1`.
 *
 * @param {object | null | undefined} renderer
 */
export function enableGpuStamp(renderer) {
  if (renderer) stamped.add(renderer)
}

/**
 * Whether GPU frame times can be read for this renderer: opted in and the
 * backend has timestamp queries.
 *
 * @param {object | null | undefined} renderer
 */
export function gpuStampAvailable(renderer) {
  return Boolean(renderer && stamped.has(renderer) && renderer.backend?.hasTimestamp)
}

/**
 * End the running GPU measurement of this renderer and start the next one.
 * Resolves to the GPU time (ms) of the passes since the previous lap, or null
 * when timing is unavailable or this was the first lap.
 *
 * @param {object | null | undefined} renderer
 * @returns {Promise<number | null>}
 */
export function lapGpuTimer(renderer) {
  if (!gpuStampAvailable(renderer)) return Promise.resolve(null)
  let lap = laps.get(renderer)
  if (!lap) {
    lap = { timer: new GPUTimer(renderer), running: false }
    laps.set(renderer, lap)
  }
  const ended = lap.running ? lap.timer.end() : null
  lap.timer.begin()
  lap.running = true
  if (!ended) return Promise.resolve(null)
  return Promise.resolve(ended).then(
    (result) => (result && Number.isFinite(result.delta) ? result.delta : null),
    () => null,
  )
}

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
 * Read GPU frame times of this renderer through `resolveGpuPassFrame()`.
 * No-op unless the renderer was opted in with `?gpuStamp=1` and supports
 * timestamp queries. Starts the first measurement.
 *
 * @param {import('three/webgpu').WebGPURenderer | null | undefined} renderer
 */
export function attachGpuTimestamps(renderer) {
  timestampRenderer = gpuStampAvailable(renderer) ? renderer : null
  if (timestampRenderer) void lapGpuTimer(timestampRenderer)
  return Boolean(timestampRenderer)
}

/**
 * Resolve the GPU time since the previous call into `passTiming.gpuRenderMs`.
 * Returns the time (ms) or null when timestamps are unavailable.
 */
export async function resolveGpuPassFrame() {
  if (!timestampRenderer) return null
  const ms = await lapGpuTimer(timestampRenderer)
  if (ms === null) return null
  passTiming.gpuRenderMs += ms
  passTiming.gpuResolves++
  return ms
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
