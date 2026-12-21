// Type-level contracts, checked by `npm run check` (tsc) and never run. Each line fails
// to type-check when the code stops producing the shape documented in records.d.ts.
import { createRun, step } from '../src/physics.js'

/** @typedef {import('./records.js').Run} Run */
/** @typedef {import('./records.js').InputLog} InputLog */

/** @type {Run} */
export const run = createRun(0)

/** Replays an input log the way server.mjs does, typed end to end. */
export function replay(/** @type {InputLog} */ inputs, /** @type {number} */ ticks) {
  /** @type {Run} */
  const r = createRun(0)
  let cursor = 0,
    direction = 0
  for (let tick = 0; tick < ticks && r.status === 'running'; tick++) {
    if (inputs[cursor]?.[0] === tick) direction = inputs[cursor++][1]
    step(r, direction)
    if (direction >= 11) direction -= 16
  }
  return r
}
