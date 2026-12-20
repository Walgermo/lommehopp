import { decimal, t } from '../i18n.js'
import { mountainName } from '../freeride.js'
import { medals } from './trial.js'
import './trial.css'

const $ = (id) => document.getElementById(id)
const seconds = (ms, digits = 3) => (ms / 1000).toFixed(digits).replace('.', decimal) + ' s'
const signed = (ms) => (ms > 0 ? '+' : ms < 0 ? '−' : '') + seconds(Math.abs(ms))
const names = () => [t('Gull'), t('Sølv'), t('Bronse')]

export function trialTarget(best) {
  const target = best?.splits[2]
  $('trialTarget').textContent = target ? t('Beste · {0}', seconds(target)) : t('Solo · uten innlogging')
}

export function trialClock(run) {
  const { frame, best, splits } = run
  const ms = Math.round(frame.time * 1000)
  const i = splits.findLastIndex((v) => v != null)
  const delta = run.delta()
  const gap = $('gap')
  $('place').textContent = seconds(splits[2] ?? ms, splits[2] == null ? 2 : 3)
  if (i >= 0 && ms - splits[i] < 2300) {
    const label = i === 2 ? t('I mål') : t('Mellomtid {0}', i + 1)
    gap.textContent = label + ' · ' + (best ? signed(splits[i] - best.splits[i]) : seconds(splits[i]))
  } else if (delta != null) {
    gap.textContent = t('Mot beste') + ' · ' + signed(delta)
  } else if (best) {
    gap.textContent = t('Beste · {0}', seconds(best.splits[2]))
  } else {
    const target = medals.findIndex((m) => m >= ms)
    gap.textContent = target < 0 ? t('Temporenn') : names()[target] + ' · ' + seconds(medals[target], 0)
  }
}

export function trialResults(run) {
  const { best, splits, style, speed, pb } = run.result
  const time = splits[2]
  const rank = medals.findIndex((limit) => time != null && time <= limit)
  const board = $('trialBoard')
  board.dataset.rank = rank
  $('trialMountain').textContent = t('Temporenn') + ' · ' + mountainName(run.frame.seed)
  const rating = time == null ? t('Tida er ute') : (names()[rank] ?? t('I mål'))
  $('trialRating').textContent = pb && best ? rating + ' · ' + t('Ny rekord!') : rating
  $('trialTime').textContent = time == null ? '—' : seconds(time)
  const table = $('trialTimes')
  table.replaceChildren()
  for (const [i, value] of splits.entries()) {
    const row = table.insertRow()
    row.insertCell().textContent = i === 2 ? t('Mål') : t('Mellomtid {0}', i + 1)
    row.insertCell().textContent = value == null ? '—' : seconds(value)
    const gap = row.insertCell()
    if (value == null || !best) gap.textContent = '—'
    else {
      const delta = value - best.splits[i]
      gap.textContent = signed(delta)
      if (delta < 0) gap.className = 'quicker'
    }
  }
  $('trialStats').textContent = t('Toppfart {0} km/t · {1} stilpoeng', speed, style)
  board.hidden = false
  $('trialAgain').focus({ preventScroll: true })
}
