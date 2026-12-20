import { HZ, SECOND, skiBase } from './physics.js'
import { startFree } from './freeride.js'

export const rewindTicks = Math.round((5 * HZ) / (2 * SECOND))

// Snow frames omit support. It was sampled at the new position before the
// yaw and pitch step, so the previous attitude gives the exact support.
export function rewind(frames, mountain, start, anchor = 'last') {
  // Re-enter before the earliest steering commitment, or drill the last
  // scoring move. Practice always branches from the original recording.
  let stop = frames.length - rewindTicks
  if (anchor === 'start') stop = 0
  if (anchor === 'fork') stop = Math.min(110, frames.length - 1)
  if (anchor === 'move') stop = frames.at(-1).lastMove - Math.round(rewindTicks / 3)
  const prefix = frames.slice(0, Math.max(0, stop))
  if (!prefix.length) return { run: startFree(start, mountain), prefix }
  // Leave render-only values in the replay. Reusing windTime would
  // freeze the live weather clock for the rest of practice.
  const { windTime, snowEdge, snowContact, curvature, ...run } = prefix.at(-1)
  const prev = prefix.at(-2) ?? startFree(start, mountain)
  run.support = skiBase(run.x, run.s, prev.yaw, prev.pitch, mountain.height)
  mountain.focus(run.x, run.s)
  return { run, prefix }
}

// Exact 10 m score splits, plus a compact path sampled every 113 ms.
// Line and split data are derived from replay frames, never score inputs.
export function recordLine(frames) {
  const path = [],
    splits = []
  for (let i = 0; i < frames.length; i++) {
    const { x, s, points } = frames[i]
    if (i % 24 === 0) path.push(Math.round(x * 10), Math.round(s * 10))
    if (s >= (splits.length + 1) * 125) splits.push(points)
  }
  const end = frames.at(-1)
  return { path, splits, line: end.line || 0, score: end.points }
}

function validTrace(t) {
  return (
    t &&
    [-1, 0, 1].includes(t.line) &&
    Number.isSafeInteger(t.score) &&
    Array.isArray(t.splits) &&
    t.splits.every(Number.isSafeInteger) &&
    Array.isArray(t.path) &&
    t.path.length >= 2 &&
    t.path.length % 2 === 0 &&
    t.path.every(Number.isSafeInteger)
  )
}

// Bound the total size even if someone frequently changes mountain codes.
export function keepLines(store, mountain, trace) {
  const key = 'freeride-lines-' + mountain.version
  let seeds = []
  try {
    const data = JSON.parse(store.getItem(key))
    if (Array.isArray(data)) seeds = data.filter((entry) => Array.isArray(entry?.lines))
  } catch {
    /* Start afresh if local data was interrupted. */
  }
  const seed = mountain.seed
  const lines = seeds.find((entry) => entry.seed === seed)?.lines.filter(validTrace) || []
  const index = lines.findIndex((t) => t.line === trace.line)
  if (index < 0) lines.push(trace)
  else if (trace.score >= lines[index].score) lines[index] = trace
  store.setItem(
    key,
    JSON.stringify([{ seed, lines }, ...seeds.filter((entry) => entry.seed !== seed).slice(0, 2)]),
  )
  return lines
}

// Match at equal distance, even if the current rider is faster than the ghost.
export function pathIndex(path, s) {
  let lo = 0,
    hi = path.length / 2
  while (lo < hi) {
    const i = (lo + hi) >>> 1
    if (path[2 * i + 1] < s * 10) lo = i + 1
    else hi = i
  }
  return lo
}
