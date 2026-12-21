// Pause: the pause menu, the paused still frame with its slow orbit, and the info dialogs.

import { photoMode } from '../photo.js'
import { dropFrame } from '../drop.js'
import * as sound from '../audio.js'
import { session } from './session.js'
import { $, all } from './dom.js'
import { endless } from './discipline.js'
import { shell } from './loop.js'
import { clear } from './controls.js'
import { finish } from './results.js'
import { reset } from './run.js'
import { game } from './context.js'

export let photo
export function drawPaused() {
  const launch =
    session.mode === 'countdown'
      ? dropFrame(session.countdown, session.duration, game.quietMotion.matches, true)
      : null
  const state = game.scene.frame(session.r, 'paused', session.elapsed)
  state.post = session.post
  state.replay = session.replay
  state.frames = session.frames
  state.orbit = session.pauseOrbit
  state.photo = photo()
  state.launch = launch
  game.scene.draw(state)
}
export function pause() {
  if (!['countdown', 'run', 'coast'].includes(session.mode) || session.paused) return
  session.paused = true
  session.pauseOrbit = 0
  session.resized = true
  sound.pauseMusic(true)
  sound.hush()
  clear()
  sound.ambience()
  $('bank').hidden = !endless || session.replay || session.mode !== 'run' || !session.r.tick
  $('pauseMenu').showModal()
}

export function bindPauseMenu() {
  session.pauseOrbit = 0
  photo = photoMode(
    $('view'),
    () => {
      session.resized = true
    },
    drawPaused,
  )
  $('graphics').addEventListener('graphicschange', () => {
    session.resized = true
  })
  $('bank').onclick = () => {
    if (!endless || session.replay || session.mode !== 'run' || !session.r.tick) return
    session.r.status = 'finished'
    session.r.manual = true
    session.frames[session.r.tick - 1] = { ...session.frames.at(-1), status: 'finished', manual: true }
    $('graphics').close()
    game.gameMenu.close()
    $('pauseMenu').close()
    finish()
  }
  $('stop').onclick = pause
  $('pauseMenu').onclose = () => {
    $('bank').hidden = true
    sound.pauseMusic(false)
    session.paused = false
    shell.retime()
  }
  $('guide').onclick = () => {
    $('info').showModal()
    clear()
  }
  all('.dismiss, .x:not(.back)').forEach((b) => (b.onclick = () => b.closest('dialog').close()))
  $('results').oncancel = (e) => {
    e.preventDefault()
    reset()
  }
}
