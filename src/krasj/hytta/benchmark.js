import { storage } from '../../storage.js'
import { freshRun, HZ, LIP, step } from './physics.js'

// The low diagonal line has a longer cascade than a neutral launch. Record
// legal steering inputs once, independent of the browser's refresh rate.
export function benchmarkTape() {
  const r = freshRun()
  const tape = []
  while (!r.done && r.tick < 17 * HZ) {
    let mask = 0
    if (r.jumpAt < 0) {
      const remaining = ((LIP - r.s) / r.v) * HZ
      const dx = 2 - r.x - r.vx * 0.09
      mask = 2 | (remaining <= 8 ? 4 : Math.abs(dx) < 0.14 ? 0 : dx < 0 ? 4 : 8)
    }
    tape.push(mask)
    step(r, mask)
  }
  return tape
}

export function crashMeter() {
  const intervals = []
  let previous,
    peak = 0,
    total = 0,
    worst = Infinity
  let first = 0,
    windowMs = 0
  return {
    sample(now, triangles) {
      peak = Math.max(peak, triangles)
      if (previous !== undefined) {
        const dt = now - previous
        intervals.push(dt)
        total += dt
        windowMs += dt
        while (windowMs >= 999) {
          worst = Math.min(worst, intervals.length - first)
          windowMs -= intervals[first++]
        }
      }
      previous = now
    },
    get fps() {
      return total ? Math.round((intervals.length * 1000) / total) : 0
    },
    result() {
      if (!intervals.length || !total) return null
      const sorted = intervals.slice().sort((a, b) => a - b)
      return {
        fps: this.fps,
        p95: Math.round(sorted[Math.ceil(sorted.length * 0.95) - 1] * 10) / 10,
        lowest: Number.isFinite(worst) ? worst : null,
        peak,
      }
    },
  }
}

// Keep records comparable. Changing render path, pixel count, or motion
// settings changes the workload. Never let a profiling override compete.
export function benchmarkKey(canvas, reduced) {
  const { rendererBackend, graphicsTier } = canvas.dataset
  return [
    // Separate the new faceted fragment workload from the old sphere meshes.
    graphicsTier === 'extreme' || graphicsTier === 'metal' ? 'hytta.benchmark.3' : 'hytta.benchmark.1',
    rendererBackend,
    graphicsTier,
    canvas.width,
    canvas.height,
    reduced ? 'reduced' : 'full',
  ].join('.')
}

export function benchmarkBest(key) {
  const best = Number(storage.getItem(key))
  return Number.isSafeInteger(best) && best > 0 ? best : 0
}

export function finishBenchmark(laps, key) {
  if (
    laps.length !== 2 ||
    laps.some((lap) => !lap.lowest || !lap.fps || !lap.peak) ||
    laps[0].broken !== laps[1].broken ||
    laps[0].score !== laps[1].score
  )
    return null
  const average = (laps[0].fps + laps[1].fps) / 2
  const lowest = Math.min(...laps.map((lap) => lap.lowest))
  const points = Math.round(70 * average + 30 * lowest)
  const best = key ? benchmarkBest(key) : 0
  const record = !!key && points > best
  if (record) storage.setItem(key, String(points))
  return {
    points,
    lowest,
    average,
    record,
    best: key ? Math.max(points, best) : null,
    peak: Math.max(...laps.map((lap) => lap.peak)),
    p95: Math.max(...laps.map((lap) => lap.p95)),
    broken: laps[0].broken,
  }
}
