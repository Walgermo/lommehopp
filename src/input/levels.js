// Analogue steering is quantized to quarter steps before it reaches a
// simulation, a replay log or a network packet. Keyboard and touch only ever
// produce -1, 0 and 1, which are levels too, so their logs stay unchanged.
export const STEPS = 4
const clamp = (x) => Math.max(-1, Math.min(1, x))

export const isLevel = (n) => Number.isFinite(n) && Math.abs(n) <= 1 && Number.isInteger(n * STEPS)

// Round to the nearest level, but only leave the current level once the
// stick has moved past its band by a margin. A resting thumb never flickers
// between two levels and floods the log with changes.
export function quantize(value, previous = 0, margin = 0.2) {
  const target = clamp(Number.isFinite(value) ? value : 0) * STEPS
  if (Math.abs(target - previous * STEPS) < 0.5 + margin) return previous
  return Math.round(target) / STEPS || 0
}

// One main-game control code per tick: lean + trim * 4 + (hop ? 16 : 0), as
// decoded by physics.step. Integer leans give exactly the historical set
// [-5, -4, -3, -1, 0, 1, 3, 4, 5] and the same set shifted by 16.
export function isRaceCode(code) {
  if (!Number.isFinite(code)) return false
  const value = code >= 11 ? code - 16 : code
  const trim = Math.round(value / 4)
  return Math.abs(trim) <= 1 && isLevel(value - trim * 4)
}
