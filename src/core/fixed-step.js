// One fixed-step clock and one render interpolator for every mode.
//
// The simulation only ever advances in whole steps of `dt` (120 Hz physics,
// 60 Hz Fjordrush), so a display frame sees 0, 1, 2 ... steps. Drawing the raw
// state then alternates step counts frame to frame (micro-judder). The clock
// keeps the remainder, and `alpha = remainder / dt` places the frame between
// the last two physics states. Rendering reads an interpolated copy and never
// writes to simulation state.

// `dt` is in whatever unit the caller accumulates (seconds of simulation time
// or ticks). Slow motion scales the time handed to add(); the step is fixed.
// A caller with a variable step threshold (Krasj's pace, src/core/shell.js
// `stride`) may assign `clock.dt` before each due().
export function fixedStep(dt, maxSteps = Infinity) {
  let steps = 0
  const clock = {
    dt,
    acc: 0,
    // Steps taken since the last add(); useful for tests and profiling.
    get steps() {
      return steps
    },
    add(time) {
      clock.acc += time
      steps = 0
    },
    // Loop as `while (clock.due() && running) { step(); clock.consume() }` so a
    // mode can still break or return mid-frame. Beyond maxSteps the backlog is
    // dropped rather than spiralling, keeping only the sub-step remainder.
    due() {
      if (clock.acc < clock.dt) return false
      if (steps < maxSteps) return true
      clock.acc %= clock.dt
      return false
    },
    consume() {
      clock.acc -= clock.dt
      steps++
    },
    // Fraction of the next step already elapsed, in [0, 1].
    get alpha() {
      return Math.min(1, Math.max(0, clock.acc / clock.dt))
    },
    reset(acc = 0) {
      clock.acc = acc
      steps = 0
    },
  }
  return clock
}

const TAU = 2 * Math.PI
const wrap = (a) => a - TAU * Math.round(a / TAU)

// Interpolated render pose between the state before the latest step and the
// state after it. Call before(state) just ahead of each step, then
// sample(state, alpha) once per frame. The returned object is reused (no
// allocation per frame) and must be treated as read-only.
//
// keys: numeric fields to blend (position, heading, lean, ...).
// angles: subset of keys blended along the shorter arc.
// base: 'current' copies every other field from the newest state (events,
//   status and integer tick stay exact); 'previous' copies them from the older
//   state and advances tick fractionally (a picture one tick behind).
// continuous(prev, state): when false the frame shows the raw state. The
//   default requires exactly one step since before(), so resets, seeks and a
//   run that stopped stepping are never blended across. cut() forces a snap.
/**
 * @param {string[]} keys
 * @param {{ angles?: string[], base?: 'current' | 'previous', continuous?: (prev: any, state: any) => boolean }} [options]
 */
export function renderPose(keys, { angles = [], base = 'current', continuous } = {}) {
  const previous = {},
    image = {}
  const turning = new Set(angles)
  let held = false
  const linked = continuous ?? ((a, b) => b.tick === a.tick + 1)
  return {
    previous,
    before(state) {
      Object.assign(previous, state)
      held = true
    },
    cut() {
      held = false
    },
    sample(state, alpha) {
      if (!held || !linked(previous, state)) return state
      Object.assign(image, base === 'previous' ? previous : state)
      for (const key of keys) {
        const a = previous[key],
          b = state[key]
        if (typeof a !== 'number' || typeof b !== 'number') continue
        image[key] = a + (turning.has(key) ? wrap(b - a) : b - a) * alpha
      }
      if (base === 'previous') image.tick += alpha
      return image
    },
  }
}
