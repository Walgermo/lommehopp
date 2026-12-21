// One input layer for every mode. Keyboard and touch keep their existing
// handlers. Gamepads are polled here and fed into the same paths: digital
// actions arrive as the mode's own key codes, so they are recorded exactly
// like a key press, and modes that can carry analogue steering read a
// quantized level from steer(). Menus use spatial focus navigation.
import { connectedPads } from './gamepad.js'
import { createBridge } from './bridge.js'
import { t } from '../i18n.js'

const LABELS = {
  steer: 'Styr',
  tilt: 'Opp / ned',
  jump: 'Hopp',
  pause: 'Pause',
  restart: 'Ny runde',
  confirm: 'Velg',
  back: 'Tilbake',
  move: 'Flytt',
}
const GLYPHS = {
  gamepad: {
    steer: '◀ L ▶',
    tilt: '▲ L ▼',
    jump: 'A',
    pause: '☰',
    restart: 'Y',
    confirm: 'A',
    back: 'B',
    move: '✚',
    extra: 'X',
  },
  keyboard: {
    steer: '← →',
    tilt: '↑ ↓',
    jump: 'Mellomrom',
    pause: 'Esc',
    restart: 'R',
    confirm: 'Enter',
    back: 'Esc',
    move: 'Tab',
  },
}
// Node tests import mode controls without a DOM. Everything below the bridge is then inert.
const browser =
  typeof document !== 'undefined' &&
  typeof document.createElement === 'function' &&
  typeof matchMedia === 'function'
const reduced = browser ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false }
let device = browser && matchMedia('(pointer: coarse)').matches ? 'touch' : 'keyboard'
const watchers = new Set()

export const lastDevice = () => device

function setDevice(next) {
  if (next === device) return
  device = next
  document.documentElement.dataset.input = next
  for (const watch of watchers) watch(next)
}

// The last-used device decides where feedback goes. Phones keep vibrate();
// a pad gets a short dual-motor pulse. Reduced motion silences both.
export function rumble(ms, strength = 0.5) {
  if (reduced.matches) return
  if (device !== 'gamepad') return void navigator.vibrate?.(ms)
  for (const pad of navigator.getGamepads?.() ?? []) {
    pad?.vibrationActuator
      ?.playEffect?.('dual-rumble', {
        duration: Math.max(40, ms * 4),
        strongMagnitude: strength,
        weakMagnitude: Math.min(1, strength + 0.25),
      })
      ?.catch?.(() => {})
  }
}

function topDialog() {
  let open
  try {
    open = document.querySelectorAll('dialog:modal')
  } catch {
    open = document.querySelectorAll('dialog[open]')
  }
  return open[open.length - 1] ?? null
}

export const visiblePanel = (selector) =>
  [...document.querySelectorAll(selector)].find((el) => el.checkVisibility?.() ?? el.offsetParent) ?? null

const FOCUSABLE = 'button, a[href], input, select, textarea, summary, [tabindex]:not([tabindex="-1"])'
export function focusables(root) {
  return [...root.querySelectorAll(FOCUSABLE)].filter(
    (el) =>
      !el.disabled &&
      !el.closest('[hidden], [inert]') &&
      el.getClientRects().length > 0 &&
      getComputedStyle(el).visibility !== 'hidden',
  )
}
const centre = (el) => {
  const r = el.getBoundingClientRect()
  return [r.left + r.width / 2, r.top + r.height / 2]
}
// Nearest element in the pressed direction, preferring ones in line with
// the current element. Falls back to document order at the edges.
export function nearest(list, current, dx, dy) {
  const [ax, ay] = centre(current)
  let best = null,
    score = Infinity
  for (const el of list) {
    if (el === current) continue
    const [x, y] = centre(el)
    const along = dx ? (x - ax) * dx : (y - ay) * dy
    if (along <= 1) continue
    const s = along + 2 * Math.abs(dx ? y - ay : x - ax)
    if (s < score) [best, score] = [el, s]
  }
  if (best) return best
  const i = list.indexOf(current) + (dx + dy > 0 ? 1 : -1)
  return list[(i + list.length) % list.length]
}
function focus(el) {
  el.focus({ focusVisible: true })
  el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
}
function key(type, code, target = document.body) {
  const event = new KeyboardEvent(type, {
    code,
    key: code === 'Space' ? ' ' : code.replace(/^Key/, ''),
    bubbles: true,
    cancelable: true,
  })
  target.dispatchEvent(event)
  return event
}
// Escape first, so a mode's own handler can veto or act. Otherwise close
// like the native Escape gesture, including the cancel event.
function back(dialog) {
  if (key('keydown', 'Escape', dialog).defaultPrevented || !dialog.open) return
  if (dialog.requestClose) dialog.requestClose()
  else if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close()
}

/**
 * Options are passed to createBridge (keys, analogue), plus
 * menu: a selector for non-dialog menu panels (the first visible one is used),
 *   or () => such a container or null;
 * legend: actions listed while playing; labels: label overrides per action.
 */
export function createInput({
  menu: panels = () => null,
  legend = ['steer', 'jump', 'pause'],
  labels = {},
  ...options
} = {}) {
  const bridge = createBridge(options)
  const menu = typeof panels === 'string' ? () => visiblePanel(panels) : panels
  const steerWatchers = new Set()
  const api = {
    // Quantized analogue steer of the first pad, 0 without a pad or in a menu.
    steer: () => level,
    onSteer(watch) {
      steerWatchers.add(watch)
      return () => steerWatchers.delete(watch)
    },
    device: () => device,
  }
  let frame = 0,
    level = 0,
    context = null,
    changed = 0,
    count = 0
  if (!browser) return api
  import('./input.css')
  const box = document.createElement('div')
  box.className = 'inputLegend'
  box.hidden = true
  box.setAttribute('aria-hidden', 'true')
  box.translate = false
  // A manual popover shares the top layer with modal dialogs. Showing it
  // again after a dialog opens keeps it above that dialog.
  const layered = 'popover' in box
  if (layered) box.popover = 'manual'
  let layer = null

  function command([kind, dx, dy], root) {
    if (kind === 'key') return void key('keydown', dx, root)
    if (kind === 'back') {
      if (root.localName === 'dialog') back(root)
      else key('keydown', 'Escape')
      return
    }
    const list = focusables(root)
    const current = list.includes(document.activeElement) ? document.activeElement : null
    if (kind === 'confirm') {
      // Nothing focused yet: take the panel's default action if it has one.
      const primary = list.find((el) => el.matches('.primary, [autofocus]'))
      if (current) current.click()
      else if (primary && root.localName !== 'dialog') primary.click()
      else if (list[0]) focus(list[0])
    } else if (current?.matches('input[type=range]') && dx) {
      dx > 0 ? current.stepUp() : current.stepDown()
      current.dispatchEvent(new Event('input', { bubbles: true }))
      current.dispatchEvent(new Event('change', { bubbles: true }))
    } else if (list.length) focus(current ? nearest(list, current, dx, dy) : list[0])
  }

  // Real time, not the frame's start: a slow frame must not age the legend or menu repeat.
  function poll() {
    const now = performance.now()
    frame = 0
    const list = connectedPads()
    const root = topDialog() || menu()
    if (root !== context) {
      context = root
      changed = now
    }
    if (list.some((p) => p.active)) setDevice('gamepad')
    const { keys, commands, steer } = bridge.step(list, root, now)
    for (const [type, code] of keys) key(type, code)
    for (const c of commands) command(c, root)
    if (steer !== level) {
      level = steer
      for (const watch of steerWatchers) watch(level)
    }
    count = list.length
    draw(root, now)
    if (count) frame = requestAnimationFrame(poll)
  }
  function wake() {
    if (!frame) frame = requestAnimationFrame(poll)
  }

  let drawn = ''
  function draw(root, now) {
    const show = count > 0 && device !== 'touch'
    box.hidden = !show
    if (layered && (!show || layer !== root) && box.matches(':popover-open')) box.hidePopover()
    if (!show) return
    if (layered && !box.matches(':popover-open')) box.showPopover()
    else if (!layered && box.parentNode !== (root ?? document.body)) (root ?? document.body).append(box)
    layer = root
    box.classList.toggle('quiet', !root && now - changed > 5000)
    const glyphs = GLYPHS[device] ?? GLYPHS.keyboard
    const actions = root ? ['move', 'confirm', 'back'] : legend
    const signature = device + actions.join()
    if (signature === drawn) return
    drawn = signature
    box.dataset.device = device
    box.replaceChildren(
      ...actions.map((action) => {
        const item = document.createElement('span')
        const glyph = document.createElement('kbd')
        const face = glyphs[action] ?? (bridge.bindings(0)?.[action] || '').replace(/^Key/, '')
        glyph.textContent = t(face)
        if (device === 'gamepad' && /^[ABXY]$/.test(face)) glyph.dataset.face = face
        item.append(glyph, ' ', t(labels[action] ?? LABELS[action] ?? action))
        return item
      }),
    )
  }

  document.documentElement.dataset.input = device
  document.body.append(box)
  addEventListener('gamepadconnected', wake)
  addEventListener('gamepaddisconnected', wake)
  addEventListener('keydown', (e) => e.isTrusted && setDevice('keyboard'), true)
  addEventListener(
    'pointerdown',
    (e) => e.isTrusted && setDevice(e.pointerType === 'mouse' ? 'keyboard' : 'touch'),
    true,
  )
  watchers.add(() => {
    changed = performance.now()
    drawn = ''
    draw(topDialog() || menu(), changed)
  })
  // Some browsers list pads that were connected before the page loaded.
  if (connectedPads().length) wake()
  return api
}
