// Run lifecycle: ready → countdown → run → post, the start buttons, and each tick's advance.

import { t as tr } from '../i18n.js'
import { venue } from '../jump-hills.js'
import { openRun } from '../ranking.js'
import { recordSnowFrame } from '../edge-spray.js'
import { EDGE } from '../jump.js'
import { collision } from '../fall.js'
import { controls } from '../physics.js'
import { markDoneForToday } from '../habit.js'
import * as sound from '../audio.js'
import { session } from './session.js'
import { $, all } from './dom.js'
import { jump, free, endless, mountain, competition, createRun, step } from './discipline.js'
import { stepper, pose } from './loop.js'
import { taps, steer, pitchInput, clear, release } from './controls.js'
import { askName, registerFall, sendScore } from './board.js'
import { finish } from './results.js'
import { setReplayCamera, clearMovie } from './replay.js'
import { game } from './context.js'

export function change(next) {
  sound.setLobby(next === 'ready' || next === 'result')
  session.pullback = 0
  $('wind').hidden = !jump || !['ready', 'run'].includes(next)
  if (jump && next === 'ready') {
    game.showWind(EDGE)
    game.jumpPanel?.ready()
  }
  $('steer').classList.remove('learnt')
  session.mode = next
  game.fjell?.change(next, session.replay)
  if (next !== 'coast') {
    $('hud').style.removeProperty('--zoom')
    $('hud').classList.remove('timed')
  }
  document.body.dataset.mode = session.mode
  $('hud').hidden = session.mode === 'ready' || session.mode === 'result' || session.mode === 'countdown'
  $('fallCombo').hidden = true
  $('liveBonus').hidden = true
  $('liveSpin').dataset.turn = ''
  $('steer').hidden = session.replay || session.mode !== 'run' || (jump && !session.r.took)
  $('takeoff').hidden = !jump || session.mode !== 'run' || session.replay || session.r.took
  $('replayCamera').hidden = !session.replay || session.mode !== 'run'
  $('exitReplay').textContent = tr('Avslutt reprise')
  $('exitReplay').hidden = !session.replay || session.mode === 'result'
  $('lapLabel').textContent = session.replay
    ? tr('Reprise')
    : jump
      ? tr('Til kanten')
      : free
        ? tr('Poeng')
        : tr('Tid')
}
export function reset() {
  game.coach?.reset()
  $('startCount').textContent = ''
  session.endReplay = null
  delete $('view').dataset.shot
  session.runningOut = false
  clearMovie()
  session.cuts = []
  sound.hush()
  session.attempt++
  all('dialog[open]').forEach((d) => d.close())
  session.paused = session.replay = false
  stepper.acc = session.post = 0
  pose.cut()
  session.inputs = []
  session.frames = []
  clear()
  document.activeElement?.blur()
  change('ready')
  game.refreshSkier()
  game.place(session.start)
  sound.ambience()
}
export async function requestStart() {
  if (session.mode !== 'ready' || $('drop').disabled) return
  if (game.fjell?.event || venue.practice) {
    session.authorization = null
    session.runName = ''
    return drop(false, !jump)
  }
  if (!session.playerName) return askName(true)
  const id = session.attempt,
    name = session.playerName,
    position = session.start,
    model = session.selectedModel
  clear()
  $('drop').disabled = true
  const timer = setTimeout(() => {
    $('dropText').textContent = tr('Kobler til …')
  }, 250)
  let label = tr('Slipp hopperen')
  let offline = false
  try {
    const auth = await openRun(competition, name, position, model)
    if (
      id !== session.attempt ||
      document.hidden ||
      document.querySelector('dialog[open]') ||
      session.start !== position ||
      model !== session.selectedModel ||
      name !== session.playerName
    )
      return
    session.authorization = auth
    session.runName = name
  } catch (error) {
    if (error.status === 409) {
      askName(true)
      $('nick').setCustomValidity(error.message)
      $('nick').reportValidity()
      return
    }
    if (error.status === 429) {
      label = tr('Vent litt og prøv igjen')
      return
    }
    // Preview / no Blob DB returns 503. Match park/pond: still allow a local run.
    session.authorization = null
    session.runName = name
    offline = true
    label = tr('Spiller uten toppliste')
  } finally {
    clearTimeout(timer)
    $('dropText').textContent = label
    $('drop').disabled = false
  }
  if (offline) $('message').textContent = tr('Kunne ikke synkronisere. Du kan fortsatt spille lokalt.')
  drop(false, !jump)
}
export function drop(again = false, staged = false) {
  session.runningOut = false
  session.endReplay = null
  delete $('view').dataset.shot
  session.podium = 0
  session.completeAt = 0
  sound.hush()
  document.activeElement?.blur()
  sound.setLobby(false, !again)
  sound.unlock()
  sound.leaveGate()
  clear()
  $('results').close()
  session.replay = again
  if (session.replay) setReplayCamera('auto')
  if (!session.replay) {
    session.attempt++
    session.frames = []
    session.inputs = []
    session.personal = false
    $('message').textContent = ''
    $('retryScore').hidden = true
    $('crashScore').hidden = true
    $('retryFall').hidden = true
    session.fallDetails = null
  }
  session.r = createRun(session.start)
  session.trigger = false
  session.quiet = session.lastHit = 0
  session.post = session.dir = 0
  stepper.acc = -0.21
  session.paused = false
  if (jump) {
    $('push').disabled = false
    $('pushLabel').textContent = tr('Sats · ett trykk')
  }
  if (staged) {
    session.duration = session.played || game.quietMotion.matches ? 2 : 2.65
    session.countdown = 0
    stepper.acc = 0
    change('countdown')
    return
  }
  change('run')
  if (free) sound.tone(425)
  else if (!session.replay) sound.raceStart(jump)
}
export function pop() {
  if (!jump && session.mode === 'run' && !session.paused && !session.replay) session.trigger = true
}
// One thumb owns the pad through takeoff. The other can still steer.
export let hopButton
export function takeoff() {
  if (jump && !session.replay && session.mode === 'run' && !session.r.took && session.r.trigger === null)
    session.trigger = true
}
export function advance() {
  if (session.replay) {
    session.r = session.frames[session.r.tick]
    return session.r
  }
  const input = game.fjell?.releaseOnly
    ? 0
    : jump
      ? session.trigger
        ? 2
        : session.r.took
          ? -pitchInput() || steer()
          : 0
      : controls(steer(), pitchInput(), game.pad.takeImpulse() || session.trigger)
  session.trigger = false
  if (input !== session.dir) {
    session.inputs.push([session.r.tick, input])
    session.dir = input
  }
  taps.clear()
  step(session.r, session.dir)
  if (session.dir >= 11) {
    if (!session.r.air) game.pad.clear()
    session.dir -= 16
  }
  if (session.dir === 2) session.dir = 0
  const frame = recordSnowFrame(session.r, session.frames.at(-1), session.elapsed)
  session.frames.push(frame)
  return frame
}
export function coast() {
  // Persist before the crash camera or finish animation can be skipped or closed.
  if (
    !session.replay &&
    session.runName &&
    session.authorization &&
    (endless ? session.r.points > 0 : session.r.status === 'finished')
  )
    sendScore()
  change('coast')
  if (!jump && session.r.status === 'finished') {
    $('lapLabel').textContent = session.replay
      ? tr('Reprise · Mål')
      : free
        ? tr('I dalen · +100')
        : tr('Sluttid')
    $('hud').classList.add('timed')
    $('cue').hidden = true
  }
  if (collision(session.r, mountain)?.dynamic) {
    $('lapLabel').textContent = session.replay
      ? tr('Reprise')
      : session.r.swept
        ? tr('Løssnøskred')
        : tr('Krasjkamera')
    if (session.replay) return
    if (session.runName && session.authorization) registerFall()
    $('exitReplay').hidden = false
    $('exitReplay').textContent = tr('Hopp over')
  }
}

export function bindRun() {
  session.countdown = 0
  session.duration = 0
  session.played = false
  $('drop').onclick = requestStart
  $('again').onclick = reset
  $('habitDone').onclick = () => {
    markDoneForToday()
    $('habitNext').hidden = true
    $('habitDone').hidden = true
    $('habitRemind').hidden = true
    $('resultLabel').textContent = tr('Ferdig for i dag')
    game.refreshHabitPin()
  }
  $('retry').onclick = reset
  $('replay').onclick = () => drop(true)
  $('fallReplay').onclick = () => {
    drop(true)
    session.r = session.frames[Math.max(0, session.frames.length - 162)]
    stepper.acc = 0
  }
  hopButton = $('pop')
  if (game.touch.matches)
    hopButton.setAttribute('aria-description', tr('Hold for å løfte skituppen. Dra opp for å senke den.'))
  hopButton.onpointerdown = (e) => {
    if (!game.touch.matches) return pop()
    if (jump || session.mode !== 'run' || session.paused || session.replay) return
    if (game.pad.down(e.pointerId, e.clientY, session.r)) hopButton.setPointerCapture(e.pointerId)
  }
  hopButton.onpointermove = (e) => game.pad.move(e.pointerId, e.clientY)
  hopButton.onlostpointercapture = release
  hopButton.onclick = (e) => {
    if (e.detail) return
    if (game.touch.matches && session.r.air && session.mode === 'run' && !session.replay && !session.paused) {
      game.pad.down('activate', 0, session.r)
      game.pad.release('activate', false)
    } else pop()
  }
  $('push').onpointerdown = takeoff
  $('push').onclick = takeoff
  $('exitReplay').onclick = () => {
    sound.hush()
    if (session.frames.at(-1)?.status === 'finished' && !endless) session.post = jump ? 1.46 : 3.8
    else if (session.frames.at(-1)?.status === 'crash') session.post = Math.max(session.post, 0.95)
    finish()
  }
  all('.back').forEach((b) => (b.onclick = reset))
}
