// Pure translation from polled pad states to the actions a page performs.
// Kept free of the DOM so the whole mapping runs under node --test.
import { digital } from './gamepad.js'
import { quantize } from './levels.js'

export const DEFAULT_KEYS = {
  left: 'ArrowLeft',
  right: 'ArrowRight',
  up: 'ArrowUp',
  down: 'ArrowDown',
  jump: 'Space',
  pause: 'Escape',
  restart: 'KeyR',
  extra: null,
}
// Pad buttons per held action. The stick and the d-pad give the directions.
const PAD = { jump: ['a', 'rb'], pause: ['start'], restart: ['y'], extra: ['x'] }
export const REPEAT_FIRST = 380
export const REPEAT_NEXT = 140

/**
 * keys: action → key code, or (slot) → such a map for local multiplayer (null: slot unused).
 * analogue: () => true while the first pad's stick steers with levels instead of keys.
 */
export function createBridge({ keys = {}, analogue = () => false } = {}) {
  const bindings =
    typeof keys === 'function'
      ? (slot) => (keys(slot) ? { ...DEFAULT_KEYS, ...keys(slot) } : null)
      : () => ({ ...DEFAULT_KEYS, ...keys })
  const pads = new Map()
  let level = 0,
    context = null

  function memory(index) {
    if (!pads.has(index))
      pads.set(index, {
        held: new Map(),
        prev: {},
        blocked: new Set(),
        sx: 0,
        sy: 0,
        mx: 0,
        my: 0,
        dir: '',
        next: 0,
      })
    return pads.get(index)
  }

  // list: readPad() states in slot order. menu: the open menu (any truthy
  // value) or null. Returns key events, menu commands and the steer level.
  function step(list, menu, now) {
    const keys = [],
      commands = []
    const release = (pad) => {
      for (const code of pad.held.values()) keys.push(['keyup', code])
      pad.held.clear()
    }
    if (menu !== context) {
      // A button that opened or closed a menu must not act again on the far side.
      for (const pad of pads.values())
        for (const [name, down] of Object.entries(pad.prev)) if (down) pad.blocked.add(name)
      context = menu
    }
    let steer = 0
    list.forEach((p, slot) => {
      const pad = memory(p.index)
      for (const name of pad.blocked) if (!p[name]) pad.blocked.delete(name)
      const free = (name) => p[name] && !pad.blocked.has(name)
      const edge = (name) => free(name) && !pad.prev[name]
      const map = bindings(slot)
      if (menu) {
        release(pad)
        const dx = p.left ? -1 : p.right ? 1 : (pad.mx = digital(p.lx, pad.mx))
        const dy = dx ? 0 : p.up ? -1 : p.down ? 1 : (pad.my = digital(p.ly, pad.my))
        const dir = dx || dy ? dx + ',' + dy : ''
        const move = dir && (dir !== pad.dir || now >= pad.next)
        if (move) pad.next = now + (dir !== pad.dir ? REPEAT_FIRST : REPEAT_NEXT)
        pad.dir = dir
        if (move) commands.push(['move', dx, dy])
        if (edge('a')) commands.push(['confirm'])
        if (edge('b') || edge('start')) commands.push(['back'])
        if (edge('y') && map?.restart) commands.push(['key', map.restart])
      } else if (map) {
        const smooth = slot === 0 && analogue()
        pad.sx = smooth ? 0 : digital(p.lx, pad.sx)
        pad.sy = digital(p.ly, pad.sy)
        const hold = (action, want) => {
          const code = map[action]
          if (!code) return
          if (want && !pad.held.has(action)) {
            pad.held.set(action, code)
            keys.push(['keydown', code])
          } else if (!want && pad.held.has(action)) {
            pad.held.delete(action)
            keys.push(['keyup', code])
          }
        }
        hold('left', free('left') || pad.sx < 0)
        hold('right', free('right') || pad.sx > 0)
        hold('up', free('up') || pad.sy < 0)
        hold('down', free('down') || pad.sy > 0)
        for (const [action, names] of Object.entries(PAD)) hold(action, names.some(free))
        if (smooth) steer = quantize(p.lx, level)
      } else release(pad)
      for (const name of Object.keys(p)) pad.prev[name] = p[name]
    })
    for (const [index, pad] of pads) {
      if (list.some((p) => p.index === index)) continue
      release(pad)
      pads.delete(index)
    }
    level = steer
    return { keys, commands, steer }
  }
  return { step, steer: () => level, bindings }
}
