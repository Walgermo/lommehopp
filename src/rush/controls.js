import { createInput, visiblePanel } from '../input/index.js'

// Split screen keys per pad slot, matching split.js: pad 1 is WASD, pad 2 the arrows.
const splitKeys = [
  { left: 'KeyA', right: 'KeyD', up: 'KeyW', down: 'KeyS', jump: 'Space', restart: null },
  { left: 'ArrowLeft', right: 'ArrowRight', up: 'ArrowUp', down: 'ArrowDown', jump: 'Enter', restart: null },
]

// Each pointer owns one control. Releasing a jump never clears a held turn.
// A pad's stick steers in quarter levels, which the room accepts as they are.
export function bindControls(onChange, enabled, { split = () => false, menu = null } = {}) {
  const pointers = new Map(),
    keys = new Set()
  const buttons = [...document.querySelectorAll('[data-key]')]
  const names = buttons.map((b) => b.dataset.key)
  let lean, pitch = 0
  const stick = createInput({
    keys: (slot) => (split() ? splitKeys[slot] : slot === 0 && { restart: null }),
    analogue: () => enabled() && !split(),
    menu: () => (enabled() || !menu ? null : visiblePanel(menu)),
    legend: ['steer', 'tilt', 'jump', 'pause'],
    labels: { tilt: 'Løft / senk' },
  })
  stick.onSteer(() => enabled() && notify())
  const has = (k) => keys.has(k) || [...pointers.values()].includes(k)
  function read(jump = false) {
    return {
      steer: Number(has('ArrowRight')) - Number(has('ArrowLeft')) || stick.steer(),
      tilt: Number(has('ArrowDown')) - Number(has('ArrowUp')),
      jump,
    }
  }
  function notify(pressed) {
    for (const b of buttons) b.classList.toggle('active', has(b.dataset.key))
    onChange(read(pressed === 'Space'))
  }
  function reset() {
    pointers.clear()
    keys.clear()
    lean = undefined
    pitch = 0
    notify()
  }
  // Preview only the local skier's pose using stepSki's 120 Hz lean response.
  // Position, ski contact, crashes and finish always come from the room.
  function predict(rider, dt) {
    if (rider.fall || rider.joints || rider.dnf || rider.finish != null) {
      lean = undefined
      pitch = 0
      return rider
    }
    const { steer, tilt } = read()
    const response = 1 - (1 - 0.062) ** (120 * dt)
    lean ??= rider.lean
    lean += (steer - lean) * response
    const offset = Math.max(-0.65, Math.min(0.65, lean - rider.lean))
    // Small anticipatory tilt while airborne, never angle a planted ski.
    pitch = rider.air > 0.05 ? pitch + (tilt * 0.025 - pitch) * response : 0
    return {
      ...rider,
      lean: rider.lean + offset,
      roll: rider.roll - (rider.air ? 0 : 0.065 * offset),
      tilt: rider.tilt + pitch,
    }
  }
  window.addEventListener('keydown', (e) => {
    if (!names.includes(e.code) || !enabled()) return
    e.preventDefault()
    if (e.repeat) return
    keys.add(e.code)
    notify(e.code)
  })
  window.addEventListener('keyup', (e) => {
    if (keys.delete(e.code)) notify()
  })
  window.addEventListener('blur', reset)
  document.addEventListener('visibilitychange', reset)
  for (const button of buttons) {
    button.onpointerdown = (e) => {
      if (!enabled()) return
      e.preventDefault()
      button.setPointerCapture(e.pointerId)
      pointers.set(e.pointerId, button.dataset.key)
      notify(button.dataset.key)
    }
    button.onlostpointercapture =
      button.onpointercancel =
      button.onpointerup =
        (e) => {
          if (pointers.delete(e.pointerId)) notify()
        }
    button.oncontextmenu = (e) => e.preventDefault()
  }
  return { reset, read, predict }
}
