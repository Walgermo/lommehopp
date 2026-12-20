// Scale rendering only. Physics, steering, targets and the fixed benchmark
// tape never depend on wall-clock speed. A single hitch must not reallocate
// the canvas, and recovery needs sustained headroom to prevent oscillation.
const budgets = [
  { pixels: 1000000, dpr: 1.65, detail: 0.75, bursts: 64, clouds: 112 },
  { pixels: 670000, dpr: 1.3, detail: 0.55, bursts: 38, clouds: 72 },
  { pixels: 420000, dpr: 1, detail: 0.36, bursts: 24, clouds: 42 },
]

export function mobileBudget() {
  let level = 0,
    slow = 0,
    fast = 0
  return {
    current: budgets[0],
    sample(dt, playing, benchmark) {
      if (!playing || benchmark || dt <= 0) {
        slow = fast = 0
        if (benchmark || !playing) level = 0
      } else {
        slow = dt > 0.035 ? slow + 1 : Math.max(0, slow - 0.5)
        fast = dt < 0.022 ? fast + dt : 0
        if (slow >= 6 || fast >= 2) {
          level = Math.max(0, Math.min(budgets.length - 1, level + (slow >= 6 ? 1 : -1)))
          slow = fast = 0
        }
      }
      this.current = budgets[benchmark ? 0 : level]
    },
    ratio(width, height, dpr) {
      return Math.min(dpr, this.current.dpr, Math.sqrt(this.current.pixels / (width * height)))
    },
  }
}
