// window.__GAME__ adapter for the main game: named scenes for tests, bench and visual checks.

import { t as tr } from '../i18n.js'
import { storage } from '../storage.js'
import { resolveWeatherName } from '../graphics.js'
import { snapshotRun } from '../debug-api.js'
import { giCapturePlan } from '../gi/index.js'
import { session } from './session.js'
import { $ } from './dom.js'
import { params, jump, free, endless, LENGTH } from './discipline.js'
import { game } from './context.js'
import { reset, drop, advance, coast } from './run.js'
import { pressed } from './controls.js'
import { finish } from './results.js'
import { updateHud } from './hud.js'
import { shell } from './loop.js'
import { currentShot } from './replay.js'

export let alpineScenes
// On /?fri=123456 these distances frame the crest, impact and settling powder.
export let freerideScenes
export function drawRun() {
  const state = game.scene.frame(session.r, session.mode, session.elapsed)
  state.post = session.post
  state.replay = session.replay
  state.frames = session.frames
  return game.scene.draw(state)
}
export function setNamedScene(name) {
  reset()
  game.place(free && name === 'fall' ? -6 : name === 'fall' ? 5 : name === 'crash' ? 9 : 0)
  if (name !== 'ready') {
    const goal = jump
      ? { 'active-play': 19, air: 40, finish: 51, fall: 80 }[name]
      : {
          ...freerideScenes,
          fall: 420,
          'active-play': 154,
          trace: 33,
          air: 93,
          finish: endless ? 190 : LENGTH - 4,
          crash: 420,
        }[name]
    if (!goal) throw Error(name)
    session.runName = ''
    drop()
    while (session.r.s < goal && session.r.status === 'running') {
      if (jump && name === 'fall' && session.r.took) pressed.set('test', 1)
      advance()
    }
    if (name === 'fall') {
      coast()
      session.post = 1.85
      drawRun()
    }
    if (name === 'crash' && session.r.status === 'crash') {
      session.post = 0.8
      finish()
    } else updateHud()
  }
  drawRun()
  // A placed scene shows its traced light at once, whatever came before it.
  if (game.scene.settleLight) {
    game.scene.settleLight()
    drawRun()
  }
  return { state: name }
}

export function bindDebug() {
  alpineScenes = jump
    ? ['ready', 'active-play', 'air', 'finish', 'fall']
    : ['ready', 'trace', 'air', 'active-play', 'finish', 'fall', 'crash']
  freerideScenes = { crest: 50, airborne: 65, touchdown: 75.4, recovery: 83, clear: 99 }
  if (endless) alpineScenes.push(...Object.keys(freerideScenes))
  shell.mode.debug = {
    ready: () => Boolean(game.scene?.renderer) && $('loading').hidden,
    state: () => ({
      ...snapshotRun(session.r),
      playMode: session.mode,
      paused: session.paused,
      replay: session.replay,
      shot: currentShot(),
      follow: game.scene.settings.camera,
      weather: resolveWeatherName(params, storage.getItem('light')),
      tier: $('view').dataset.graphicsTier,
      settled: game.scene.fall?.settled,
      fallSpeed: game.scene.fall?.speed,
    }),
    camera: () => ({
      follow: game.scene.settings.camera,
      shot: currentShot() || '',
      available: false,
    }),
    scenes: alpineScenes,
    bookmarks: jump ? giCapturePlan() : [],
    setScene: setNamedScene,
    motionBlur: () => game.scene.settings.blur,
    setMotionBlur: (on) => {
      game.scene.settings.blur = on
      storage.setItem('shutter', on ? 'yes' : 'no')
      $('motion').querySelector('span').textContent = tr('Fartsuskarphet · ') + (on ? tr('På') : tr('Av'))
      $('motion').setAttribute('aria-pressed', String(on))
    },
  }
  if (import.meta.env.DEV) {
    window.__THREE_GAME_DIAGNOSTICS__ = {
      get renderer() {
        return { ...game.scene.renderer.info.render, ...game.scene.renderer.info.memory }
      },
      get state() {
        return {
          ...session.r,
          mode: session.mode,
          paused: session.paused,
          replay: session.replay,
          shot: currentShot(),
          settled: game.scene.fall?.settled,
          fallSpeed: game.scene.fall?.speed,
        }
      },
    }
    window.__THREE_GAME_TEST_HOOKS__ = {
      setPausedForScreenshot(b) {
        shell.setHeld(b)
      },
      setState: setNamedScene,
    }
  }
}
