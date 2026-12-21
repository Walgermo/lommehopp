// End of a run: score, personal best, results dialog, crash details and submission.

import { decimal, t as tr } from '../i18n.js'
import { storage } from '../storage.js'
import { venue } from '../jump-hills.js'
import { technique } from '../jump-ui.js'
import { jumpScore } from '../jump-score.js'
import { showJump, showFall } from '../results.js'
import { highlights } from '../cuts.js'
import { collision } from '../fall.js'
import { METRE, KPH } from '../physics.js'
import { recordFinishedRun, downloadReminder } from '../habit.js'
import { showTargets } from '../progress-ui.js'
import * as sound from '../audio.js'
import { session } from './session.js'
import { $ } from './dom.js'
import {
  jump,
  free,
  endless,
  mountain,
  LENGTH,
  sport,
  legacyDuel,
  bestKey,
  metres,
  clock,
  isBetter,
} from './discipline.js'
import { completeScore } from './loop.js'
import { clear } from './controls.js'
import { sendScore } from './board.js'
import { game } from './context.js'
import { change } from './run.js'

export function finish() {
  const result = session.frames.at(-1)
  if (!result) return
  session.r = result
  const won = endless ? session.r.points > 0 : session.r.status === 'finished'
  sound.ambience()
  clear()
  const points = jump ? jumpScore(session.r) : null
  const score = free ? session.r.points : jump ? points?.total : session.r.ms
  const violent = !!collision(session.r, mountain)?.dynamic
  $('fallReplay').hidden = !violent
  $('results').classList.toggle('with-fall', violent)
  if (!session.replay && (!game.localRun() || venue.practice) && won && isBetter(score, session.best)) {
    session.best = score
    session.personal = true
    storage.setItem(bestKey, session.best)
    game.bestUI()
  }
  $('resultLabel').textContent = won
    ? session.personal
      ? tr('Ny lokal rekord')
      : jump
        ? tr('Stående landing')
        : tr('I mål')
    : jump
      ? tr('Fall · hoppet teller ikke')
      : free
        ? tr('Brutt · ') + clock(session.r.points) + tr(' før fallet')
        : tr('Brutt etter ') + clock(session.r.ms)
  $('resultTitle').textContent = won ? clock(score) : tr(session.r.reason)
  if (endless) {
    const label =
      session.r.status === 'crash'
        ? tr(session.r.reason)
        : session.r.manual
          ? tr('Tur avsluttet')
          : tr('Tiden er ute')
    $('resultLabel').textContent = (session.personal ? tr('Ny lokal rekord · ') : '') + label
    $('resultTitle').textContent = clock(score)
  }
  $('distance').textContent = metres(Math.round(Math.min(LENGTH, session.r.s) * METRE * 100))
  $('top').textContent = Math.round(session.r.top * KPH) + tr(' km/t')
  $('jump').textContent = metres(Math.round(session.r.longest * METRE * 100))
  if (jump) {
    $('distance').textContent = metres(session.r.cm)
    showJump(points, game.quietMotion.matches)
    $('technique').hidden = false
    $('technique').classList.add('jumpAdvice')
    $('technique').textContent = technique(session.r)
    if (!session.replay) game.jumpPanel?.finish(session.r, points, session.inputs, session.personal)
    $('jump').textContent =
      session.r.trigger === null ? tr('Ingen') : Math.round(session.r.quality * 100) + ' %'
  }
  $('share').hidden = !won || game.localRun()
  const habitNext = $('habitNext')
  const habitDone = $('habitDone')
  const habitRemind = $('habitRemind')
  // Keep habit CTAs after a reprise — only refresh them on a real finish.
  if (!session.replay && !game.localRun() && (won || endless)) {
    const habit = recordFinishedRun(sport, {
      score,
      best: session.personal,
      won,
    })
    showTargets(habit.targets)
    if (habitNext && habit.next) {
      habitNext.hidden = false
      $('habitNextReason').textContent = habit.next.reason
      const nextLink = $('habitNextLink')
      nextLink.textContent = habit.next.label
      nextLink.href = habit.next.href
    }
    if (habitDone) habitDone.hidden = false
    if (habitRemind) {
      habitRemind.hidden = false
      habitRemind.onclick = () => downloadReminder(habit.next?.mode || sport)
    }
  } else if (!session.replay && habitNext) {
    habitNext.hidden = true
    if (habitDone) habitDone.hidden = true
    if (habitRemind) habitRemind.hidden = true
  }
  if (violent) {
    $('crashScore').hidden = false
    $('fallRank').hidden = game.localRun()
    if (!endless) $('resultLabel').textContent = tr(session.r.reason)
    if (!session.fallDetails && game.scene.fall?.settled) session.fallDetails = game.scene.fall.score()
    showFall(session.fallDetails, endless)
  }
  $('duelResult').hidden = !won || !game.targetMs || game.localRun()
  if (won && game.targetMs) {
    if (free || (jump && !legacyDuel))
      $('duelResult').textContent =
        score === game.targetMs
          ? tr('Uavgjort!')
          : score > game.targetMs
            ? tr('Du vant med ') + clock(score - game.targetMs) + '!'
            : tr('Du manglet ') + clock(game.targetMs - score) + '.'
    else if (jump) {
      $('duelResult').textContent =
        session.r.cm === game.targetMs
          ? tr('Dødt løp!')
          : session.r.cm > game.targetMs
            ? tr('Du hoppet ') + metres(session.r.cm - game.targetMs) + tr(' lenger!')
            : tr('Du manglet ') + metres(game.targetMs - session.r.cm) + '.'
    } else {
      const seconds = (Math.abs(game.targetMs - session.r.ms) / 1000).toFixed(3).replace('.', decimal)
      $('duelResult').textContent =
        session.r.ms === game.targetMs
          ? tr('Dødt løp!')
          : session.r.ms < game.targetMs
            ? tr('Du slo tiden med ') + seconds + ' s!'
            : tr('Du var ') + seconds + tr(' s bak.')
    }
  }
  if (won && !session.replay && session.runName && session.authorization && session.mode !== 'coast')
    sendScore()
  if (!session.replay)
    session.cuts = highlights(session.frames, mountain).map((cut) => ({ ...cut, title: tr(cut.title) }))
  session.orbitTime = 0
  session.completeAt = 0
  if (!session.replay && (!points || game.quietMotion.matches)) completeScore()
  session.runningOut = jump && won
  change('result')
  session.resized = true
  $('results').classList.toggle('record-run', session.personal && !session.replay)
  $('results').classList.toggle('has-points', !!points)
  if (!session.replay) $('results').setAttribute('data-burst', '')
  if (!session.replay)
    game.fjell?.finish({
      start: session.start,
      frames: session.frames,
      inputs: session.inputs,
      personal: session.personal,
    })
  game.coach?.result(session.frames, session.personal, session.replay, session.start)
  $('results').showModal()
  $('results').scrollTop = 0
  $('again').focus({ preventScroll: true })
}
