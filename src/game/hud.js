// In-run HUD: speed, clock, split and gap readouts, and the live crash notice.

import { language, decimal, t as tr } from '../i18n.js'
import { cmToEdge, timingPhase, timingResult } from '../timing.js'
import { landingGuide } from '../jump-ui.js'
import { LIMIT, remaining } from '../wild.js'
import { finishZoom } from '../finish.js'
import { EDGE, HILL } from '../jump.js'
import { clamp, controls, LENGTH as raceLength, METRE, KPH } from '../physics.js'
import { session } from './session.js'
import { $ } from './dom.js'
import { jump, free, endless, LENGTH, metres, clock } from './discipline.js'
import { game } from './context.js'
import { hopButton } from './run.js'
import { pitchInput, steer } from './controls.js'

// Always read the pose just drawn. Server confirmation may arrive while
// slow motion is still playing and must never give away the final score.
export function liveCrash(fall) {
  const { total, speed, cm, degrees, headFirst, airCm, heightCm, airBonus } = fall.score()
  $('fallCombo').hidden = false
  $('cue').hidden = true
  $('liveFall').textContent = total + tr(' fallpoeng')
  $('liveBonus').hidden = !headFirst
  $('liveImpact').textContent = tr('Støt ') + (speed / 10).toFixed(1).replace('.', decimal) + tr(' km/t')
  $('liveSlide').textContent = metres(cm)
  $('liveAir').hidden = !airBonus
  if (airBonus)
    $('liveAir').textContent =
      tr('Høyde ') + heightCm + tr(' cm · I lufta ') + airCm + ' cm · +' + airBonus + ' p'
  const spin = $('liveSpin')
  const turn = String(Math.floor(degrees / 180))
  if (spin.dataset.turn !== turn) {
    spin.dataset.turn = turn
    const mark = document.createElement('b')
    spin.replaceChildren(mark)
  }
  spin.firstChild.textContent = degrees + '°'
  $('pace').textContent = Math.round(fall.speed * KPH)
}
export function updateHud() {
  $('clock').textContent = clock(free ? session.r.points : session.r.ms)
  $('pace').textContent = Math.round(Math.hypot(session.r.vx, session.r.v, session.r.vy) * KPH)
  const progress = jump
    ? clamp(session.r.took ? session.r.flight / (110 * HILL) : session.r.s / EDGE)
    : endless
      ? 1 - session.r.tick / LIMIT
      : clamp(session.r.s / LENGTH)
  $('fraction').style.transform = 'scaleX(' + progress + ')'
  if (endless) {
    const left = remaining(session.r.tick)
    $('lapLabel').textContent =
      (session.replay ? tr('Reprise') : tr('Poeng')) +
      ' · ' +
      Math.floor(left / 60) +
      ':' +
      String(left % 60).padStart(2, '0')
  }
  const inFlight = !jump && session.r.air > 0.025 && session.r.s > 1
  if (!jump) {
    hopButton.hidden = !game.touch.matches && inFlight
    const pitch = game.pad.pitch(session.r)
    const state = pitch > 0 ? 'lift' : pitch < 0 ? 'lower' : inFlight ? 'air' : 'ground'
    if (hopButton.dataset.state !== state) hopButton.dataset.state = state
  }
  $('steer').classList.toggle('learnt', !jump && !inFlight && session.r.tick > 490)
  $('tilt').hidden = game.touch.matches || !inFlight
  document.querySelector('#steer .cap').hidden = !jump
  $('lower').classList.toggle('held', pitchInput() < 0)
  $('raise').classList.toggle('held', pitchInput() > 0)
  $('cue').classList.remove('ok')
  if (!jump && !endless) {
    $('hud').style.setProperty('--zoom', finishZoom(session.r.s - LENGTH + raceLength))
    if (session.r.s >= LENGTH - 11)
      $('lapLabel').textContent = session.replay ? tr('Reprise · ⅛×') : tr('Saktefilm · ⅛×')
  }
  let cue =
    session.r.air > 0.38 && session.r.s > 3
      ? tr('Hopp · ') + metres(Math.round(session.r.flight * METRE * 100))
      : ''
  if (jump) {
    game.showWind(session.r.s)
    $('lapLabel').textContent =
      (session.replay ? tr('Reprise · ') : '') + (session.r.took ? tr('Lengde') : tr('Til kanten'))
    $('clock').textContent = session.r.took
      ? metres(session.r.cm || Math.round(session.r.flight * METRE * 100))
      : Math.round(cmToEdge(session.r.s)) + ' cm'
    $('takeoff').hidden = session.r.took || session.replay
    $('steer').hidden = !session.r.took || session.replay || session.mode !== 'run'
    const cm = cmToEdge(session.r.trigger ?? session.r.s)
    const locked = session.r.trigger !== null
    if (!session.r.took && !session.replay) {
      if ($('push').disabled !== locked) {
        $('push').disabled = locked
        $('pushLabel').textContent = locked ? tr('Sats registrert') : tr('Sats · ett trykk')
      }
    }
    const trim = Math.round(((0.14 - 0.32 * session.r.angle) * 180) / Math.PI)
    const guide = landingGuide(session.r)
    document.querySelector('#steer .cap').textContent = guide?.label ?? tr('Vinkel ') + trim + '° / 15°'
    const feedback = session.r.took && session.r.airSteps < 30
    if (feedback || (!session.r.took && locked)) cue = timingResult(session.r.trigger)
    else if (!session.r.took) cue = ''
    else if (guide) cue = guide.cue
    else if (session.r.air < 3 * HILL && session.r.flight > 10 * HILL) cue = tr('Landing · ⅒×')
    else if (trim > 21) cue = tr('For høyt')
    else if (trim < 5) cue = tr('Løft tuppen')
    else cue = trim >= 14 && trim <= 16 ? tr('Godt løft') : tr('← Løft · Senk →')
    $('cue').classList.toggle(
      'ok',
      session.r.took && !feedback
        ? (guide?.good ?? (trim >= 14 && trim <= 16))
        : locked && timingPhase(cm) === 'hit',
    )
  }
  if (free && !cue && !session.r.chain && session.r.s < 25) cue = tr('Sving og land mykt for poeng')
  if (free && session.r.chain && session.r.tick - session.r.lastMove <= 325 && !cue) {
    cue =
      tr(session.r.trick) +
      ' +' +
      session.r.award +
      (session.r.chain > 1 ? ' · ×' + (1 + (session.r.chain - 1) * 0.25).toLocaleString(language) : '')
    $('cue').classList.add('ok')
  }
  if (session.mode === 'run' && session.r.snowLoad > 0.38 && !session.r.air) {
    $('cue').classList.remove('ok')
    cue = Math.abs(session.r.lean) > 0.45 ? tr('Løssnø · Rett opp') : tr('Løssnøskred')
  }
  $('cue').hidden = !cue
  $('cue').textContent = cue
  const side = jump ? -pitchInput() || steer() : steer()
  $('turnL').classList.toggle('held', side < 0)
  $('turnR').classList.toggle('held', side > 0)
  if (!session.replay) game.fjell?.update(session.r, session.frames, controls(side, pitchInput(), false))
  game.coach?.hud(session.r, session.replay)
}
