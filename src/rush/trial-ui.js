import { decimal, t } from '../i18n.js'
import { mountainName } from '../freeride.js'
import { medals, intervals } from './trial.js'
import { mostToGain, sectorLink, sectorTime } from './sector.js'
import './trial.css'

const $ = (id) => document.getElementById(id)
const seconds = (ms, digits = 3) => (ms / 1000).toFixed(digits).replace('.', decimal) + ' s'
const signed = (ms) => (ms > 0 ? '+' : ms < 0 ? '−' : '') + seconds(Math.abs(ms))
const names = () => [t('Gull'), t('Sølv'), t('Bronse')]

export function trialTarget(best) {
  const target = best?.splits[2]
  $('trialTarget').textContent = target ? t('Beste · {0}', seconds(target)) : t('Solo · uten innlogging')
}

export function ghostPosition(run) {
  const ms = Math.round(1000 * run.frame.time)
  const { pace } = run.best
  const end = (run.practice.sector + 1) * intervals / 3
  const i = pace.findIndex(value => value > ms)
  if (i < 0 || i > end) return end
  return i - 1 + (ms - pace[i - 1]) / (pace[i] - pace[i - 1])
}

export function trialClock(run) {
  const { frame, best, splits } = run
  const ms = Math.round(frame.time * 1000)
  const i = splits.findLastIndex((v) => v != null)
  const delta = run.delta()
  const gap = $('gap')
  const skill = $('trialSkill')
  if (run.practice) {
    const { sector, friend } = run.practice
    const elapsed = frame.phase === 'countdown' ? 0 : (splits[sector] ?? ms) - run.startMs
    $('place').textContent = seconds(elapsed, 2)
    skill.textContent = t('Øving · Etappe {0}', sector + 1)
    gap.textContent = frame.phase === 'countdown' || delta == null
      ? t('Mål · {0}', seconds(sectorTime(best.splits, sector)))
      : (friend ? t('Mot venn') : t('Mot beste')) + ' · ' + signed(delta)
    const at = ghostPosition(run)
    const length = frame.course.length
    $('practiceMark').style.left = (100 * length * at / intervals / (length + 36)) + '%'
    return
  }
  skill.textContent = t('Gull · 31 s + {0}/2 skjær eller {1}/2 snarveier', Math.min(2, run.carves), run.shortcuts)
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
    gap.textContent = target === 0 ? '' : target < 0 ? t('Temporenn') : names()[target] + ' · ' + seconds(medals[target], 0)
  }
}

export function trialResults(run, practice) {
  const { best, splits, style, speed, pb, rank } = run.result
  const single = run.practice
  const time = single ? sectorTime(splits, single.sector) : splits[2]
  const board = $('trialBoard')
  board.dataset.rank = rank
  $('trialMountain').textContent = (single ? t('Øving · Uten rekord') : t('Temporenn')) + ' · ' + mountainName(run.frame.seed)
  let rating = names()[rank] ?? t('I mål')
  if (single && time != null) rating = t('Etappe {0}', single.sector + 1) + ' · ' + signed(run.delta())
  if (time == null) rating = t('Tida er ute')
  $('trialRating').textContent = pb && best ? rating + ' · ' + t('Ny rekord!') : rating
  $('trialTime').textContent = time == null ? '—' : seconds(time)
  $('vsBest').textContent = single?.friend ? t('Mot venn') : t('Mot beste')
  $('trialCopy').textContent = ''
  const table = $('trialTimes')
  table.replaceChildren()
  const reference = single?.reference ?? (pb ? run.trace() : best)
  const focus = !single && time != null ? mostToGain(splits, best) : -1
  for (let i = 0; i < 3; i++) {
    if (single && i !== single.sector) continue
    const value = sectorTime(splits, i)
    const row = table.insertRow()
    const label = row.insertCell()
    label.textContent = t('Etappe {0}', i + 1)
    if (reference && !single) {
      const start = document.createElement('button')
      start.textContent = t('Øv · {0}', i + 1)
      start.onclick = () => practice({ sector: i, reference })
      label.replaceChildren(start)
    }
    row.classList.toggle('focus', i === focus)
    row.insertCell().textContent = value == null ? '—' : seconds(value)
    const gap = row.insertCell()
    if (value == null || !best) gap.textContent = '—'
    else {
      const delta = value - sectorTime(best.splits, i)
      gap.textContent = signed(delta)
      if (delta < 0) gap.className = 'quicker'
    }
    const share = row.insertCell()
    if (value == null) continue
    const link = document.createElement('button')
    link.textContent = t('Del')
    link.setAttribute('aria-label', t('Del etappe {0}', i + 1))
    link.onclick = async () => {
      const url = sectorLink(location.href, run.frame.seed, i, run.trace().tape)
      try {
        await navigator.clipboard.writeText(url)
        $('trialCopy').textContent = t('Lenke til etappe {0} kopiert', i + 1)
      } catch {
        prompt(t('Kopier lenke'), url)
      }
    }
    share.append(link)
  }
  $('trialHint').textContent = single
    ? t('Samme inngangsfart og spor. Slå den lilla markøren.')
    : focus < 0 ? '' : (best && sectorTime(splits, focus) > sectorTime(best.splits, focus)
      ? t('Mest tid tapt på etappe {0}. Øv mot rekordsporet.', focus + 1)
      : t('Lengste etappe · {0}. Øv mot rekordsporet.', focus + 1))
  $('trialStats').textContent = single ? t('Mål · {0}', seconds(sectorTime(best.splits, single.sector))) :
    t('Toppfart {0} km/t · {1} stilpoeng', speed, style) + ' · ' + t('Gull krever 31 s og to rene skjær eller styring gjennom begge snarveiene.')
  board.hidden = false
  board.scrollTop = 0
  $('trialAgain').focus({ preventScroll: true })
}
