// The main game's frame loop on the shared mode shell (src/core/shell.js): 120 Hz physics ticks,
// slow-motion rate, idle throttling, broadcast camera cuts and the interpolated render.

import { t as tr } from '../i18n.js'
import { jumpReplay } from '../jump-replay.js'
import { updateTally } from '../results.js'
import { skateTime, slideAt, runoutTime } from '../finish.js'
import { createShowcase } from '../showcase.js'
import { dropFrame } from '../drop.js'
import { HILL, jumpField } from '../jump.js'
import { collision } from '../fall.js'
import { renderPose } from '../core/fixed-step.js'
import { createShell } from '../core/shell.js'
import { DT, SECOND, KPH } from '../physics.js'
import { rumble } from '../input/index.js'
import * as sound from '../audio.js'
import { session } from './session.js'
import { $ } from './dom.js'
import { jump, free, endless, mountain, LENGTH, sport, discipline } from './discipline.js'
import { game } from './context.js'
import { idleGate } from './idle-gate.js'
import { photo, drawPaused, pause } from './pause.js'
import { pressed, steer, clear } from './controls.js'
import { change, advance, coast } from './run.js'
import { updateHud, liveCrash } from './hud.js'
import { currentShot } from './replay.js'
import { finish } from './results.js'

export function completeScore() {
  sound.reward(session.personal ? 'record' : session.r.status === 'crash' ? 'fall' : 'score')
  session.completeAt = session.elapsed + 0.66
}
export let repeatWait, lastIdle
// --- Frame loop on the shared mode shell (src/core/shell.js) -----------------
// Physics runs in whole 120 Hz steps at the slow-motion rate of the moment;
// each frame draws the pose interpolated between the last two steps.
export let starting = false,
  launch,
  slow = false,
  rate = 0.5,
  live = false,
  broadcast
// Menus drawn outside the game: the picker's preview clips and menu snow.
export function background(now) {
  if (game.collection.open) return false
  // The preview clips replace the live scene while the picker is open.
  if (game.picker.open && !document.hidden) {
    sound.gateWind(jump, free, session.start, true)
    if ($('board').open) game.menuSnow(now)
    if (!session.resized) return false
  } else if (!document.hidden && !photo()) game.menuSnow(now)
}
// The pause screen orbits at most 30 Hz; the game menu frames the toy once.
export function holdFrame(dt, now) {
  if (session.cancelFilm) return true
  if (session.paused) {
    const still = game.quietMotion.matches || photo()
    if (!still) session.pauseOrbit += dt
    if (!session.resized && (still || now - lastIdle < 32)) return true
    session.resized = false
    lastIdle = now
    drawPaused()
    return true
  }
  // Frame the selected toy alongside the menu. Only re-render the portrait
  // on open, resize or a lighting change, leaving the start gate untouched.
  if (session.mode === 'ready' && game.gameMenu.open) {
    sound.gateWind(jump, free, session.start, true)
    if (!session.resized) return true
    session.resized = false
    if (innerWidth >= 900 && innerHeight > 540) {
      const state = game.scene.frame(session.r, 'paused', session.elapsed)
      state.launch = jump ? null : dropFrame(0, 2.65, game.quietMotion.matches, true)
      game.scene.draw(state)
    } else {
      game.scene.draw(game.scene.frame(session.r, 'ready', session.elapsed))
    }
    return true
  }
  session.elapsed += dt
}
// Keep polling input and menus every frame. The reduced-motion home screen
// has no showcase. Let the first frames settle, then refresh only once a
// second for late-loading assets. Resize and lighting changes redraw at once.
let welcomeSince
export function throttle(now) {
  if (
    session.mode === 'ready' &&
    game.atPickerHome &&
    !game.welcome.hidden &&
    game.quietMotion.matches &&
    !session.resized &&
    !pressed.size &&
    !session.drag
  ) {
    welcomeSince ??= now
    if (now - welcomeSince >= 750) return 1000
  } else welcomeSince = undefined

  // Touch idle frames drop skipped time (shell option carry).
  if (!game.touch.matches || session.resized || (session.mode !== 'ready' && session.mode !== 'result'))
    return 0
  if (document.querySelector('dialog[open]:not(#results):not(#graphics)') && !session.runningOut)
    return Infinity
  return session.mode === 'ready' && !pressed.size && !session.drag ? 32 : 0
}
const skipGate = idleGate()
export function update(dt, now) {
  const gate = session.mode === 'ready' && game.welcome.hidden && !game.picker.open
  // Wind and steering stay on the input clock, even when the picture holds.
  if (gate) sound.gateWind(jump, free, session.start)
  const d = session.mode === 'ready' ? steer() : 0
  if (skipGate(now, session, gate && game.quietMotion.matches, pressed.size || d)) return false

  if (session.mode !== 'result' && (!game.touch.matches || session.mode === 'run')) game.scene.adapt(dt)
  launch = undefined
  broadcast = undefined
  starting = session.mode === 'countdown'
  const count = $('startCount')
  if (starting) {
    session.countdown += dt
    launch = dropFrame(session.countdown, session.duration, game.quietMotion.matches, true)
    if (tr(launch.label) !== count.textContent) {
      const number = document.createElement('span')
      number.textContent = tr(launch.label)
      count.replaceChildren(number)
      count.dataset.go = String(launch.left <= 0)
      if (launch.left > 0) sound.countBeep()
    }
    if (!launch.reduced && launch.t >= -0.6 && launch.t - dt < -0.6) sound.tone(640)
    if (launch.left <= 0) {
      session.played = true
      launch = null
      change('run')
      sound.raceStart()
      updateHud()
    }
  } else if (
    count.textContent &&
    (session.mode !== 'run' || (session.countdown += dt) >= session.duration + 0.56)
  ) {
    count.textContent = ''
  }
  if (session.mode === 'ready') {
    session.pullback = Math.max(0, session.pullback - dt)
    if (jump) {
      repeatWait = d ? repeatWait + dt : 0
      if (repeatWait > 0.29) {
        game.place(session.start + d)
        repeatWait = 0.19
      }
    } else if (d) game.place(session.start + d * dt * 6.5)
    $('minus').classList.toggle('held', d < 0)
    $('plus').classList.toggle('held', d > 0)
  }
  live = session.mode === 'run' && !starting
  if (live) {
    const macroCut = currentShot() === 'macro'
    slow =
      macroCut ||
      (jump
        ? session.r.took && session.r.flight > 10 * HILL && session.r.air < 3 * HILL
        : session.r.s >= LENGTH - 11)
    rate = macroCut ? 0.075 : discipline.rate(slow)
    if (!jump && !session.replay) $('lapLabel').textContent = discipline.lapLabel()
  }
}
export function tick() {
  const onTable = jump && !session.r.took
  const waiting = onTable && session.r.trigger === null
  const hopping = session.r.hopLaunch
  pose.before(session.r)
  const frame = advance()
  if (session.r.rockTap?.tick === session.r.tick) sound.rockGlide(session.r.rockTap.force, session.r.lean)
  if (!session.replay) {
    if ((waiting && frame.trigger !== null) || (!hopping && frame.hopLaunch)) sound.takeoffInput(frame)
    if (free && (frame.lastMove === frame.tick || frame.exitTick === frame.tick)) sound.moveAward(frame)
  }
  if (onTable && session.r.took) sound.releaseSki(session.r)
  for (const e of session.r.brushes) if (e.tick === session.r.tick) sound.branch(e)
  // Detect touchdown in the 120 Hz loop. Several steps can be batched
  // into one animation frame and the last jump step ends the run.
  if (frame.snowContact === 'landing') {
    game.pad.clear()
    for (const [id, d] of pressed) if (typeof id === 'number' && Math.abs(d) === 4) pressed.delete(id)
    if (session.r.status !== 'crash') {
      sound.land(session.r, slow)
      if (!session.replay && !game.quietMotion.matches)
        rumble(session.r.shock > 0.55 ? 16 : 8, session.r.shock > 0.55 ? 0.8 : 0.4)
    }
  }
}
export function late(dt, now) {
  if (live) {
    sound.ambience(session.r, slow, mountain)
    updateHud()
    if (session.r.status !== 'running') {
      if (session.r.status === 'finished' && !endless) {
        if (!session.replay && !jump) {
          sound.tone(523, 0.45)
          sound.reward('line')
        }
      } else if (session.r.status === 'crash') sound.hit(session.r, collision(session.r, mountain))
      if (endless && session.r.status === 'finished') {
        finish()
        return false
      }
      coast()
      sound.stopMotion()
    }
  } else if (session.mode === 'coast') {
    session.post += dt
    const stopped =
      session.r.status === 'finished'
        ? jump
          ? slideAt(session.frames.at(-1), runoutTime(session.post), jumpField)
          : slideAt(session.frames.at(-1), skateTime(session.post), mountain)
        : null
    sound.coast(stopped || session.r, game.scene.fall, session.post)
    if (stopped) $('pace').textContent = Math.round(Math.hypot(stopped.v, stopped.vx, stopped.vy) * KPH)
    if (game.scene.fall) {
      if (game.scene.impact > 1.25 && session.post > session.lastHit + 0.19) {
        sound.thump(game.scene.impact, game.scene.fall, game.scene.impactPoint)
        session.lastHit = session.post
      }
      if (game.scene.fall.settled) session.quiet += dt
      if (session.quiet > 0.55) finish()
    } else if (
      stopped
        ? jump
          ? session.post > 0.72
          : stopped.stoppedFor > 0.49 || session.post > 4.25
        : session.post > 0.88
    )
      finish()
  }
  if (session.mode === 'result') {
    if (jump && updateTally(now, game.quietMotion.matches) && !session.replay) completeScore()
    if (!session.replay && session.podium && session.completeAt && session.elapsed >= session.completeAt) {
      sound.reward(session.podium)
      session.podium = 0
      session.completeAt = 0
    }
    const gliding = session.runningOut
    if (gliding) {
      session.post += dt
      const glide = slideAt(session.frames.at(-1), runoutTime(session.post), jumpField)
      if (glide.stoppedFor > 0.36) {
        session.runningOut = false
        sound.ambience()
        if (!session.replay && !game.quietMotion.matches) session.endReplay = jumpReplay(session.frames)
      } else sound.coast(glide, null, session.post)
    } else if (session.endReplay && !game.quietMotion.matches) {
      broadcast = session.endReplay(dt)
      if (broadcast?.release) sound.releaseSki(broadcast.frame)
      if (broadcast?.landing) sound.land(broadcast.frame, true)
      if (!broadcast) {
        session.endReplay = null
        delete $('view').dataset.shot
      } else if ($('view').dataset.shot !== broadcast.shot) $('view').dataset.shot = broadcast.shot
    } else if (!game.quietMotion.matches) session.orbitTime += dt
    if (
      !session.resized &&
      !gliding &&
      !broadcast &&
      (game.quietMotion.matches || now - session.lastOrbit < 32)
    )
      return false
    session.lastOrbit = now
  }
  session.resized = false
}
export function render(alpha) {
  const shot = broadcast?.shot ?? currentShot()
  // Practice also holds the clock briefly, but the ski is already on the hill.
  const lift = session.mode === 'run' && !session.r.tick && !game.coach?.practising && stepper.acc < 0
  let demo
  if (game.atPickerHome && !game.welcome.hidden && session.mode === 'ready' && !game.quietMotion.matches) {
    if (!session.showcase) {
      session.showcase = createShowcase()
      session.showcaseStart = session.elapsed
    }
    demo = session.showcase(session.elapsed - session.showcaseStart)
    if (!game.cycleLighting) demo.sky = null
    game.welcome.style.setProperty('--fade', demo.fade)
  } else if (session.showcase) {
    session.showcase = null
    game.welcome.style.removeProperty('--fade')
  }
  if (demo) {
    game.scene.drawShowcase(demo, session.elapsed)
  } else {
    const state = game.scene.frame(
      broadcast
        ? broadcast.frame
        : lift
          ? liftFrame(session.r)
          : session.mode === 'run' && session.r.status === 'running'
            ? pose.sample(session.r, alpha)
            : session.r,
      session.mode,
      session.elapsed,
    )
    state.post = broadcast ? broadcast.post : session.post
    state.replay = session.replay || !!broadcast
    state.frames = session.frames
    state.shot = shot
    state.orbit = session.mode === 'result' ? session.orbitTime : 0
    state.intro = game.welcome.hidden && !game.picker.open ? session.pullback / 0.62 : 1
    state.launch = launch
    const snowMix = game.scene.draw(state)
    if (session.mode === 'coast' && game.scene.fall) liveCrash(game.scene.fall)
    sound.avalanche(snowMix, session.mode === 'coast' || shot === 'macro')
  }
  if (!game.loading.hidden) {
    game.loading.hidden = true
    document.body.classList.remove('booting')
    if (game.openPickerOnLoad) game.chooseMode()
  }
}
// Physics runs in whole 120 Hz steps; each frame draws an interpolated pose
// between the last two steps so frames that ran 1 or 2 (3 or 4) steps match.
export let shell
export let stepper
// The skier settles into the gate during the start hold: one reused pose
// object instead of a full-state spread every frame (fresh for a new run).
let liftPose = {},
  liftSource = null
function liftFrame(r) {
  if (liftSource !== r) ((liftPose = {}), (liftSource = r))
  Object.assign(liftPose, r).y = r.y - 0.48 * (stepper.acc / 0.21) ** 2
  return liftPose
}
export let poseKeys
export let pose

export function createLoop() {
  repeatWait = 0
  lastIdle = -Infinity
  shell = createShell(
    {
      name: sport,
      load: game.load,
      background,
      pre: holdFrame,
      throttle,
      update,
      simulating: () => live,
      rate: () => rate,
      canStep: () => session.r.status === 'running',
      step: tick,
      late,
      render,
      resize() {
        session.resized = true
      },
      pause(why) {
        if (why === 'hidden') {
          sound.hush()
          if (session.runningOut || session.mode === 'ready') sound.ambience()
        }
        if (why !== 'lost') clear()
        pause()
      },
      resume: () => game.startAudio(),
    },
    // Slow motion scales simulated time: 1 / SECOND clock units per second.
    { canvas: $('view'), dt: DT, units: 1 / SECOND, maxDelta: 0.12, pauseOnBlur: true, carry: false },
  )
  stepper = shell.clock
  poseKeys = [
    'x',
    'y',
    's',
    'yaw',
    'pitch',
    'roll',
    'lean',
    'trim',
    'bank',
    'sink',
    'vx',
    'v',
    'vy',
    'snowRoll',
  ]
  pose = renderPose(poseKeys)
}
