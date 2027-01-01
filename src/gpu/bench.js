import { compileStats } from './compile-stats.js'
import { t } from '../i18n.js'
import { realNow } from './real-clock.js'
import { ShadowNode } from 'three/webgpu'
import { gpuStampAvailable, lapGpuTimer } from './pass-timing.js'

/**
 * In-page benchmark: open any mode with `?bench=1` (phones need no tooling).
 *
 * - A virtual clock: every animation frame advances game time by exactly
 *   `benchDt` ms (default 1000/60) through the rAF timestamp and
 *   performance.now(), so the same scripted run is simulated and drawn on any
 *   device, at any frame rate. Adaptive resolution therefore stays at the
 *   tier's full size.
 * - A fixed script per mode (see SCRIPTS) starts once the mode is ready.
 * - Per frame it records CPU time (the sum of all rAF callbacks: script and
 *   render submission, real clock), the real frame interval, draw calls and
 *   triangles (renderer.info.update), pipelines created (compile-stats.js)
 *   and, with `&gpuStamp=1`, GPU frame time (three's GPUTimer, see pass-timing.js).
 * - The result is shown with a copy button and set on
 *   `window.__LOMMEHOPP_BENCH__` for tools/bench-run.mjs.
 *
 * Parameters: bench=1, benchFrames (240), benchWarmup (30), benchDt (ms),
 * benchWait=1 (start only when window.__BENCH_GO__ is set, so a tool can
 * start a heap profiler first), benchStep=1 (see below), benchIdle=1 (no
 * script: the idle start screen).
 */

const params = new URLSearchParams(typeof location === 'undefined' ? '' : location.search)
export const benchEnabled = params.get('bench') === '1'

const FRAMES = Math.max(10, Number(params.get('benchFrames')) || 240)
const WARMUP = Math.max(0, Number(params.get('benchWarmup') ?? 30) || 0)
const DT = Number(params.get('benchDt')) || 1000 / 60

// Inputs at frame offsets after ready. Keys are dispatched on document and
// bubble to window, where the modes listen.
const SCRIPTS = {
  // Open the main game with #fortsett so the welcome screen is skipped.
  main: [[0, { click: '#drop' }]],
  pond: [
    [0, { click: '#drop' }],
    [4, { key: 'ArrowUp', code: 'ArrowUp', hold: true }],
  ],
  park: [[0, { click: '#drop' }]],
  krasj: [[0, { click: '#drop' }]],
  hytta: [[0, { click: '#benchmark' }]],
  // A solo time trial on the daily course.
  rush: [[0, { click: '#trial' }]],
}

function modeName(path) {
  if (path.includes('vannsklie')) return 'pond'
  if (path.includes('triksparken')) return 'park'
  if (path.includes('hytta')) return 'hytta'
  if (path.includes('krasj')) return 'krasj'
  if (path.includes('fjordrush')) return 'rush'
  return 'main'
}

function stats(values) {
  if (!values.length) return null
  const sorted = Float64Array.from(values).sort()
  const at = (p) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))]
  const round = (v) => Math.round(v * 100) / 100
  let sum = 0
  for (const v of sorted) sum += v
  return {
    p50: round(at(0.5)),
    p95: round(at(0.95)),
    p99: round(at(0.99)),
    max: round(sorted.at(-1)),
    mean: round(sum / sorted.length),
  }
}

let renderer = null
const counters = { drawCalls: 0, triangles: 0, shadowMaps: 0 }
// Per-object draws and triangles over the measured frames (LOD / culling audit).
const audit = new Map()
let auditing = false

/** Called by createGameRenderer for every mode. */
export function benchAttach(next) {
  if (!benchEnabled || !next?.info) return
  renderer = next
  const update = next.info.update
  next.info.update = function (object, count, instanceCount) {
    counters.drawCalls++
    const triangles = object.isMesh || object.isSprite ? instanceCount * (count / 3) : 0
    counters.triangles += triangles
    if (auditing) {
      let row = audit.get(object)
      if (!row) audit.set(object, (row = [0, 0]))
      row[0]++
      row[1] += triangles
    }
    return update.call(this, object, count, instanceCount)
  }
  // Every shadow map actually rendered (cascades included), whatever policy a mode uses.
  const proto = ShadowNode?.prototype
  if (proto?.updateShadow && !proto.updateShadow.benchWrapped) {
    const original = proto.updateShadow
    proto.updateShadow = function (frame) {
      counters.shadowMaps++
      return original.call(this, frame)
    }
    proto.updateShadow.benchWrapped = true
  }
}

function heaviest(frames, n = 12) {
  const label = (o) => {
    for (let p = o; p; p = p.parent) if (p.name) return p === o ? p.name : p.name + ' > ' + (o.name || o.type)
    if (o.geometry?.attributes.fanSeat) return 'pondCrowd'
    return o.type
  }
  return [...audit]
    .sort((a, b) => b[1][1] - a[1][1])
    .slice(0, n)
    .map(([o, [draws, triangles]]) => ({
      name: label(o),
      type: o.type,
      ...(o.isInstancedMesh && { instances: o.count }),
      frustumCulled: o.frustumCulled,
      drawsPerFrame: Math.round((draws / frames) * 10) / 10,
      trianglesPerFrame: Math.round(triangles / frames),
    }))
}

function dispatch(action) {
  if (action.click) document.querySelector(action.click)?.click()
  if (action.key) {
    const init = { key: action.key, code: action.code, bubbles: true, cancelable: true }
    document.dispatchEvent(new KeyboardEvent('keydown', init))
    if (!action.hold) document.dispatchEvent(new KeyboardEvent('keyup', init))
  }
}

function show(result) {
  const box = document.createElement('div')
  box.style.cssText =
    'position:fixed;inset:auto 8px 8px 8px;z-index:2147483647;max-height:60vh;overflow:auto;' +
    'background:#0b1622ee;color:#e8f1f8;font:12px/1.35 ui-monospace,monospace;padding:10px;border-radius:8px'
  const copy = document.createElement('button')
  copy.textContent = t('Kopier JSON')
  copy.style.cssText = 'float:right;font:inherit;padding:6px 10px'
  const text = JSON.stringify(result, null, 2)
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(text)
      copy.textContent = t('Kopiert')
    } catch {
      getSelection()?.selectAllChildren(pre)
    }
  }
  const title = document.createElement('strong')
  title.textContent =
    t('Ytelsestest ferdig') + ` · CPU p50 ${result.cpuMs?.p50} ms · p95 ${result.cpuMs?.p95} ms`
  const pre = document.createElement('pre')
  pre.style.cssText = 'white-space:pre-wrap;margin:8px 0 0'
  pre.textContent = text
  box.append(copy, title, pre)
  document.body.append(box)
}

function install() {
  const realRaf = window.requestAnimationFrame.bind(window)
  let virtual = realNow(),
    frameStamp = -1,
    frameCpu = 0,
    frameStart = 0
  const mode = modeName(location.pathname)
  // benchIdle=1 measures the idle start screen (no script input).
  const script = params.get('benchIdle') === '1' ? [] : (SCRIPTS[mode] ?? [])
  const state = (window.__LOMMEHOPP_BENCH__ = {
    mode,
    phase: 'loading',
    frame: -1,
    done: false,
    runScene: undefined,
    waitForFrame: undefined,
  })
  const rows = []
  // A held debug scene can run multiple times without another page load.
  // Only the benchmark runner uses this path. Ordinary bench links retain the overlay.
  const named = params.get('benchScene')
  let complete
  if (named && params.get('debug') === '1') {
    state.runScene = async () => {
      if (complete || pending) throw Error('Benchmark already running')
      window.__GAME__.setPaused(true)
      await window.__GAME__.setScene(named)
      const initial = window.__GAME__.state
      audit.clear()
      rows.length = gpuMs = gpuFrames = 0
      state.phase = 'loading'
      state.done = false
      window.__BENCH_GO__ = true
      window.__GAME__.setPaused(false)
      const result = await new Promise((resolve) => {
        complete = resolve
      })
      return { initial, result, end: window.__GAME__.state }
    }
  }
  let index = -1,
    pending = 0,
    gpuMs = 0,
    gpuFrames = 0,
    lastCompiles = 0,
    lastReal = 0,
    heapStart = 0,
    shadowStart = null
  // Shadow maps rendered / reused and the policy's own cost (shadow-policy.js).
  const shadowTotals = () => {
    const totals = { updates: 0, skipped: 0, ms: 0 }
    for (const p of window.__LOMMEHOPP_SHADOW__?.policies ?? []) {
      totals.updates += p.updates
      totals.skipped += p.skipped
      totals.ms += p.ms
    }
    return totals
  }

  performance.now = () => virtual
  const start = () => {
    if (state.phase !== 'loading' || !window.__GAME__?.ready) return
    if (params.get('benchWait') === '1' && !window.__BENCH_GO__) return
    state.phase = 'running'
    index = 0
    lastCompiles = compileStats.pipelines + compileStats.compute
    heapStart = performance.memory?.usedJSHeapSize ?? 0
    shadowStart = shadowTotals()
  }
  function endFrame(real) {
    if (index < 0) return start()
    auditing = index + 1 >= WARMUP
    for (const [at, action] of script) if (at === index) dispatch(action)
    const compiles = compileStats.pipelines + compileStats.compute
    // Lap every frame (warm-up too) so each recorded lap spans one frame.
    const gpuLap = gpuStampAvailable(renderer) ? lapGpuTimer(renderer) : null
    if (index >= WARMUP) {
      const game = complete && window.__GAME__.state
      rows.push([
        frameCpu,
        real - lastReal,
        counters.drawCalls,
        counters.triangles,
        compiles - lastCompiles,
        counters.shadowMaps,
        renderer?.info.render.frameCalls,
        renderer?.domElement.width,
        renderer?.domElement.height,
        game && (game.playMode ?? game.phase),
      ])
      if (gpuLap) {
        pending++
        gpuLap
          .then((ms) => {
            if (ms !== null) {
              gpuMs += ms
              gpuFrames++
            }
          })
          .finally(() => pending--)
      }
    }
    lastCompiles = compiles
    lastReal = real
    state.frame = index++
    if (rows.length >= FRAMES) finish()
  }
  async function finish() {
    auditing = false
    if (complete) window.__GAME__.setPaused(true)
    state.phase = 'finishing'
    index = -Infinity
    for (let i = 0; pending && i < 100; i++) await new Promise((resolve) => setTimeout(resolve, 20))
    const column = (c) => rows.map((row) => row[c])
    const hitches = rows.filter((row) => row[4] > 0).length
    const result = {
      mode,
      url: location.pathname + location.search,
      backend: renderer?.backend?.isWebGPUBackend ? 'webgpu' : renderer ? 'webgl' : null,
      tier:
        /** @type {HTMLCanvasElement | null} */ (document.querySelector('canvas[data-graphics-tier]'))?.dataset
          .graphicsTier ?? null,
      viewport: [innerWidth, innerHeight, devicePixelRatio],
      drawingBuffer: renderer ? [renderer.domElement.width, renderer.domElement.height] : null,
      frames: rows.length,
      warmup: WARMUP,
      virtualDtMs: Math.round(DT * 100) / 100,
      cpuMs: stats(column(0)),
      renderCalls: stats(column(6)),
      ...(complete && {
        buffers: [...new Set(rows.map((r) => r[7] + 'x' + r[8]))],
        phases: [...new Set(column(9))],
        undrawn: rows.filter((r) => !r[2]).length,
        over60Hz: rows.filter((r) => r[1] > 1000 / 60 + 0.1).length,
        slowestPercentMs: stats(
          column(1)
            .sort((a, b) => b - a)
            .slice(0, Math.ceil(rows.length / 100)),
        )?.mean,
        textureBytes: renderer.info.memory.texturesSize,
      }),
      intervalMs: stats(column(1)),
      gpuMs: gpuFrames ? { mean: Math.round((gpuMs / gpuFrames) * 100) / 100, frames: gpuFrames } : null,
      drawCalls: stats(column(2)),
      triangles: stats(column(3)),
      shadowMapRendersPer100Frames: Math.round((column(5).reduce((a, b) => a + b, 0) / rows.length) * 100),
      heaviest: heaviest(rows.length),
      shadowMaps: (() => {
        const end = shadowTotals()
        if (!end.updates && !end.skipped) return null
        const frames = WARMUP + rows.length
        return {
          updates: end.updates - shadowStart.updates,
          reused: end.skipped - shadowStart.skipped,
          policyMsPerFrame: Math.round(((end.ms - shadowStart.ms) / frames) * 1000) / 1000,
        }
      })(),
      compileHitches: hitches,
      pipelinesCreated: column(4).reduce((a, b) => a + b, 0),
      heapGrowthMB: performance.memory
        ? Math.round(((performance.memory.usedJSHeapSize - heapStart) / 1e6) * 100) / 100
        : null,
      userAgent: navigator.userAgent,
    }
    Object.assign(state, { phase: 'done', done: true, result })
    if (complete) {
      complete(result)
      complete = null
    } else show(result)
  }
  // benchStep=1: frame N+1 only runs once a tool raises __BENCH_ALLOW__
  // past N (deterministic screenshots of consecutive frames).
  const stepping = params.get('benchStep') === '1'
  if (stepping) window.__BENCH_ALLOW__ = 0
  // Hold the virtual clock and auxiliary callbacks (including Three's own
  // rAF) until the game can request its next frame. The next real interval
  // still includes the entire wait, even if the browser fired many rAFs.
  let waiting = false
  state.waitForFrame = (promise) => {
    waiting = true
    const resume = () => {
      waiting = false
    }
    promise.then(resume, resume)
  }
  const schedule = (callback) =>
    realRaf((real) => {
      if (waiting && real !== frameStamp) return schedule(callback)
      if (stepping && index >= 0 && index >= window.__BENCH_ALLOW__ && real !== frameStamp)
        return schedule(callback)
      if (real !== frameStamp) {
        if (frameStamp >= 0) endFrame(frameStamp)
        frameStamp = real
        frameCpu = 0
        counters.drawCalls = counters.triangles = counters.shadowMaps = 0
        virtual += DT
      }
      frameStart = realNow()
      try {
        callback(virtual)
      } finally {
        frameCpu += realNow() - frameStart
      }
    })
  window.requestAnimationFrame = schedule
  // Keep a frame boundary even when a mode only draws on demand.
  window.requestAnimationFrame(function idle() {
    window.requestAnimationFrame(idle)
  })
}

if (benchEnabled && typeof window !== 'undefined') install()
