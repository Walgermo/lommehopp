import { HZ, SECOND, skiBase } from './physics.js'
import { startFree } from './freeride.js'

export const rewindTicks = Math.round((5 * HZ) / (2 * SECOND))

// Snow frames omit support. It was sampled at the new position before the
// yaw and pitch step, so the previous attitude gives the exact support.
export function rewind(frames, mountain, start) {
  const prefix = frames.slice(0, Math.max(0, frames.length - rewindTicks))
  if (!prefix.length) return { run: startFree(start, mountain), prefix }
  // Leave render-only values in the replay. Reusing windTime would
  // freeze the live weather clock for the rest of practice.
  const { windTime, snowEdge, snowContact, curvature, ...run } = prefix.at(-1)
  const prev = prefix.at(-2) ?? startFree(start, mountain)
  run.support = skiBase(run.x, run.s, prev.yaw, prev.pitch, mountain.height)
  mountain.focus(run.x, run.s)
  return { run, prefix }
}
