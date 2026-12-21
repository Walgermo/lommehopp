// Run controls: keyboard, gamepad stick, touch steering and the pointer drag on the view.

import { createInput } from '../input/index.js'
import { session } from './session.js'
import { $ } from './dom.js'
import { jump } from './discipline.js'
import { game } from './context.js'
import { exitMovie, cameraButton } from './replay.js'
import { reset, requestStart, takeoff, pop } from './run.js'
import { pause } from './pause.js'

// Pads send the same key codes as the keyboard. Descents also take the
// stick as quarter-step lean levels; ski jumping keeps integer inputs.
export let stick
export let pressed
// Preserve a short tap even if it starts and ends between animation frames.
export let taps
export function steer() {
  const vals = [...pressed.values(), ...taps.values()]
  return Number(vals.includes(1)) - Number(vals.includes(-1)) || stick.steer()
}
export function pitchInput() {
  const thumb = game.pad.pitch(session.r)
  if (thumb) return thumb
  const vals = [...pressed.values(), ...taps.values()]
  return Number(vals.includes(4)) - Number(vals.includes(-4))
}
export function clear() {
  game.pad.clear()
  pressed.clear()
  session.drag = null
  taps.clear()
}
export function press(key, d) {
  if (session.mode === 'ready') game.place(session.start + d * (jump ? 1 : 0.4))
  if (session.mode === 'run' && typeof key === 'number' && !session.replay) taps.set(key, d)
  pressed.set(key, d)
}
export let menuKeys
export function release(e) {
  game.pad.release(e.pointerId, e.type !== 'pointerup')
  if (e.type === 'pointercancel' || (e.type === 'lostpointercapture' && pressed.has(e.pointerId)))
    taps.delete(e.pointerId)
  if (session.drag?.id === e.pointerId) session.drag = null
  pressed.delete(e.pointerId)
}

export function bindControls() {
  stick = createInput({
    keys: { extra: 'KeyC' },
    analogue: () => !jump && game.welcome.hidden,
    legend: jump ? ['steer', 'jump', 'pause', 'restart'] : ['steer', 'tilt', 'jump', 'pause', 'restart'],
    labels: jump ? { jump: 'Sats' } : { tilt: 'Løft / senk' },
  })
  pressed = new Map()
  taps = new Map()
  session.drag = null
  menuKeys = { KeyG: 'visual', KeyT: 'leaders', KeyH: 'guide' }
  addEventListener('keydown', (e) => {
    if (!game.loading.hidden || e.isComposing || e.defaultPrevented || e.altKey || e.metaKey || e.ctrlKey)
      return
    const code = e.code
    if (!game.welcome.hidden) {
      if (code === 'Space' || code === 'Enter' || code === 'NumpadEnter') {
        e.preventDefault()
        if (!e.repeat) game.enterGame()
      }
      return
    }
    const dialog = document.activeElement?.closest('dialog[open]') || document.querySelector('dialog[open]')
    const editing =
      e.target instanceof HTMLElement &&
      (e.target.matches('input:not([type=range]), textarea, select') || e.target.isContentEditable)
    if (
      game.fjell &&
      session.mode === 'ready' &&
      e.shiftKey &&
      !editing &&
      !dialog &&
      (code === 'ArrowLeft' || code === 'ArrowRight')
    ) {
      e.preventDefault()
      game.place(session.start + (code === 'ArrowLeft' ? -0.01 : 0.01))
      return
    }
    if (editing || e.shiftKey) return
    if ($('cinema').open) {
      if (code === 'Space' || code === 'Escape') {
        e.preventDefault()
        if (!e.repeat) exitMovie()
      }
      return
    }
    if (dialog) {
      if (code === 'KeyB' && !e.repeat && (dialog === $('results') || dialog === $('graphics'))) {
        e.preventDefault()
        $('music').click()
        return
      }
      if (code === 'Escape') {
        if (e.repeat) e.preventDefault()
        return
      } // Native dialog cancellation closes only the top layer.
      if (code === 'Space' && e.target instanceof HTMLButtonElement && e.target !== $('again')) {
        if (e.repeat) e.preventDefault()
        return
      }
      const commands =
        dialog === $('results')
          ? {
              Space: 'again',
              KeyP: 'replay',
              KeyK: 'movie',
              KeyF: 'fallReplay',
              KeyT: 'ranking',
              KeyD: 'share',
              KeyR: 'reset',
            }
          : dialog === $('graphics')
            ? { KeyM: 'motion', KeyC: 'chase' }
            : dialog === $('pauseMenu')
              ? {
                  KeyR: 'reset',
                  KeyF: 'photoMode',
                  KeyG: 'pauseVisual',
                  KeyM: 'motion',
                  KeyB: 'music',
                  KeyC: 'chase',
                }
              : dialog === game.gameMenu
                ? menuKeys
                : {}
      const id = commands[code]
      if (id) {
        e.preventDefault()
        if (!e.repeat) {
          if (id === 'reset') reset()
          else if (!$(id).hidden && !$(id).disabled) $(id).click()
          else if (code === 'KeyT') $('leaders').click()
        }
      }
      return
    }
    if (code === 'Space' && e.repeat) {
      e.preventDefault()
      return
    }
    if (session.mode === 'ready' && !e.repeat && Object.hasOwn(menuKeys, code)) {
      e.preventDefault()
      $(menuKeys[code]).click()
      return
    }
    if (
      code === 'Space' &&
      e.target instanceof HTMLButtonElement &&
      e.target.matches(':focus-visible') &&
      e.target !== cameraButton &&
      e.target !== $('drop')
    ) {
      if (e.repeat) e.preventDefault()
      return
    }
    if (code === 'KeyC' && !e.repeat) {
      if (!cameraButton.hidden) cameraButton.click()
      else if (!jump && !session.replay) $('chase').click()
    }
    if (!e.repeat && code === 'KeyB') $('music').click()
    if (!e.repeat && code === 'KeyM') $('motion').click()
    if (['ArrowUp', 'ArrowDown', 'KeyW', 'KeyS'].includes(code)) {
      e.preventDefault()
      if (!e.repeat && session.mode === 'run')
        pressed.set(code, code === 'ArrowUp' || code === 'KeyW' ? -4 : 4)
    } else if (['ArrowLeft', 'ArrowRight', 'KeyA', 'KeyD'].includes(code)) {
      e.preventDefault()
      if (!e.repeat) press(code, code === 'ArrowLeft' || code === 'KeyA' ? -1 : 1)
    } else if (code === 'Space' || code === 'Escape' || code === 'KeyR') {
      e.preventDefault()
      if (e.repeat) return
      if ((code === 'Escape' || code === 'Space') && !$('exitReplay').hidden) $('exitReplay').click()
      else if (code === 'KeyR') reset()
      else if (session.mode === 'ready' && code === 'Escape') $('menuButton').click()
      else if (session.mode === 'ready' && code === 'Space') requestStart()
      else if (code === 'Space') {
        if (jump) takeoff()
        else pop()
      } else pause()
    }
  })
  addEventListener('keyup', (e) => pressed.delete(e.code))
  // Blur, a hidden tab and device loss pause through the shell (pause hook).
  for (const [key, d] of [
    ['minus', -1],
    ['plus', 1],
    ['turnL', -1],
    ['turnR', 1],
    ['lower', -4],
    ['raise', 4],
  ]) {
    const b = $(key)
    b.onpointerdown = (e) => {
      b.setPointerCapture(e.pointerId)
      press(e.pointerId, d)
    }
    b.onclick = (e) => {
      if (e.detail) return
      if (session.mode === 'ready') game.place(session.start + d * (jump ? 1 : 0.5))
      else if (session.mode === 'run' && !session.paused && !session.replay) taps.set(key, d)
    }
    b.onlostpointercapture = release
  }
  $('view').onpointerdown = (e) => {
    if (session.paused || session.replay || (session.mode === 'ready' && session.drag)) return
    if (session.mode === 'ready')
      session.drag = {
        id: e.pointerId,
        x: e.clientX,
        start: session.start,
        span: jump ? 22 : game.scene.openingSpan(),
      }
    else if (session.mode === 'run' && jump && !session.r.took) takeoff()
    else if (session.mode === 'run') press(e.pointerId, e.clientX < innerWidth / 2 ? -1 : 1)
    e.target.setPointerCapture(e.pointerId)
  }
  $('view').onpointermove = (e) => {
    if (session.drag?.id === e.pointerId)
      game.place(session.drag.start + ((e.clientX - session.drag.x) * session.drag.span) / innerWidth)
    else if (session.mode === 'run' && pressed.has(e.pointerId) && Math.abs(e.clientX - innerWidth / 2) > 10)
      press(e.pointerId, e.clientX < innerWidth / 2 ? -1 : 1)
  }
  $('view').onlostpointercapture = release
  addEventListener('pointerup', release)
  addEventListener('pointercancel', release)
  screen.orientation?.addEventListener('change', clear)
}
