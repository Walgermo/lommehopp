/**
 * Adaptive render scale from the measured frame rate.
 *
 * Shared by the alpine game (`scene.js`) and the other views (Fjordrush,
 * Vannsklie, Triksparken, Krasj). It only scales the drawing buffer: physics,
 * timing and replays never depend on it.
 *
 * Long windows and hysteresis keep a shader compile or a single late frame
 * from changing quality. Below 49 Hz the scale steps down to a per-tier
 * floor, above 58 Hz it recovers in small steps, and every change waits out a
 * cooldown before the next measurement.
 */

/** Lowest render scale per tier (ytelse, kvalitet, ultra). */
export const SCALE_FLOOR = Object.freeze([0.66, 0.7, 0.77])

const SLOW_HZ = 49
const FAST_HZ = 58

/**
 * @param {object} [options]
 * @param {boolean} [options.mobile=false] Shorter windows and bigger steps on phones.
 * @param {number} [options.tier=0] Index into `floors`.
 * @param {readonly number[]} [options.floors=SCALE_FLOOR]
 * @param {number} [options.maxGap=Infinity] A longer interval is a pause (an idle
 *   or reduced-motion view that stopped drawing), not a slow frame: it
 *   restarts the measurement window instead of counting.
 * @param {number} [options.settle=1.2] Seconds of drawing before the first
 *   measurement, while the first pipelines compile.
 */
export function frameBudget({ mobile = false, tier = 0, floors = SCALE_FLOOR, maxGap = Infinity, settle = 1.2 } = {}) {
  let measured = 0,
    samples = 0,
    cooldown = settle,
    last = null,
    phaseKey
  const span = mobile ? 1.3 : 2.4
  const budget = {
    /** Multiplier for the drawing-buffer pixel ratio, in (0, 1]. */
    scale: 1,
    get tier() {
      return tier
    },
    /**
     * Back to full resolution, for example after a tier or scene change. The
     * first measurement waits `wait` seconds so the new pipelines can compile.
     */
    reset(nextTier = tier, wait = settle) {
      tier = nextTier
      budget.scale = 1
      measured = samples = 0
      cooldown = wait
      last = null
    },
    /**
     * Keep the current scale but start a new measurement after `wait`
     * seconds, for example when a view switches between menu, run and
     * result: the new phase compiles its own pipelines.
     */
    restart(wait = settle) {
      measured = samples = 0
      cooldown = Math.max(cooldown, wait)
    },
    /**
     * `restart()` when `key` differs from the previous call's key. Views call
     * it with their phase or mode every frame.
     */
    phase(key) {
      if (key === phaseKey) return
      const first = phaseKey === undefined
      phaseKey = key
      if (!first) budget.restart()
    },
    /**
     * Feed one frame interval in seconds. Returns true when `scale` changed
     * and the caller should resize its drawing buffer.
     *
     * `locked` pins full resolution (deterministic captures, film links,
     * replays, benchmarks); `hidden` pauses measuring without changing scale.
     * `idle` marks a frame from a deliberately throttled loop (menus, ready
     * screens at 20–30 Hz): it says nothing about the GPU, so it restarts
     * the window instead of counting as a slow frame.
     */
    sample(seconds, { hidden = globalThis.document?.hidden ?? false, locked = false, idle = false } = {}) {
      if (locked) {
        measured = samples = 0
        if (budget.scale === 1) return false
        budget.scale = 1
        return true
      }
      if (!(seconds > 0) || hidden) return false
      if (idle || seconds > maxGap) {
        measured = samples = 0
        return false
      }
      if (cooldown > 0) {
        cooldown -= seconds
        return false
      }
      measured += seconds
      samples++
      if (measured < span) return false
      const hz = samples / measured
      measured = samples = 0
      const floor = floors[tier] ?? floors[0]
      const next =
        hz < SLOW_HZ
          ? Math.max(floor, budget.scale - (mobile && hz < 35 ? 0.18 : 0.1))
          : hz > FAST_HZ
            ? Math.min(1, budget.scale + 0.05)
            : budget.scale
      if (Math.abs(next - budget.scale) <= 0.01) return false
      budget.scale = next
      cooldown = mobile && hz < 35 ? 1 : 3
      return true
    },
    /**
     * `sample()` for views that draw from their own loop without a frame
     * interval: measures the gap since the previous call (milliseconds, as
     * `performance.now()`). Several draws in one frame count once.
     */
    tick(now = globalThis.performance?.now() ?? 0, options) {
      const seconds = last === null ? 0 : (now - last) / 1000
      if (last !== null && seconds <= 0.001 && !options?.locked) return false
      last = now
      return budget.sample(seconds, options)
    },
  }
  return budget
}
