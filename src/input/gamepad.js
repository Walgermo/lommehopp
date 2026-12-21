// Pure Gamepad API reading. No DOM, so the mapping can be tested with a mock.
// Button indices follow the W3C "standard" mapping (Xbox layout names).
export const BUTTONS = {
  a: 0,
  b: 1,
  x: 2,
  y: 3,
  lb: 4,
  rb: 5,
  lt: 6,
  rt: 7,
  back: 8,
  start: 9,
  up: 12,
  down: 13,
  left: 14,
  right: 15,
}
export const DEAD_ZONE = 0.22
const OUTER = 0.94

// Radial dead zone, rescaled so the usable range still reaches full lock
// at the rim. Worn sticks that rest at 0.15 read as exactly zero.
export function deadZone(x, y, inner = DEAD_ZONE) {
  const length = Math.hypot(x, y)
  if (!(length > inner)) return [0, 0]
  const scale = Math.min(1, (length - inner) / (OUTER - inner)) / length
  return [x * scale, y * scale]
}

const pressed = (button) =>
  !!button && (typeof button === 'object' ? button.pressed || button.value > 0.5 : button > 0.5)

// Non-standard pads still get face buttons and the first stick. Their
// d-pad usually arrives as axes, so it is read as part of the stick.
export function readPad(gamepad) {
  const state = { index: gamepad.index, standard: gamepad.mapping === 'standard' }
  for (const [name, index] of Object.entries(BUTTONS)) {
    state[name] =
      (state.standard || index < 4 || name === 'start' || name === 'back') &&
      pressed(gamepad.buttons?.[index])
  }
  const [x, y] = deadZone(gamepad.axes?.[0] ?? 0, gamepad.axes?.[1] ?? 0)
  state.lx = x
  state.ly = y
  state.active = Object.values(BUTTONS).some((i) => pressed(gamepad.buttons?.[i])) || x !== 0 || y !== 0
  return state
}

// Connected pads in index order. Chrome returns null holes after an unplug.
export function connectedPads(source = globalThis.navigator) {
  let list
  try {
    list = source?.getGamepads?.() ?? []
  } catch {
    return [] // Blocked by a permissions policy.
  }
  return [...list].filter((p) => p?.connected !== false && p).map(readPad)
}

// Digital direction from a stick with hysteresis: on past 0.5, held down to 0.3.
export function digital(value, previous = 0) {
  if (previous && Math.sign(value) === previous && Math.abs(value) > 0.3) return previous
  return Math.abs(value) > 0.5 ? Math.sign(value) : 0
}
