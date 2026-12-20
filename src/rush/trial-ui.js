import { decimal, t } from '../i18n.js'
import { mountainName } from '../freeride.js'
import { medals, intervals, challengeLine } from './trial.js'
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

function routeName({ kind, side }) {
  if (kind === 'main') return t('Hovedløypa')
  if (kind === 'ice') return side < 0 ? t('← Venstre råk') : t('Høyre råk →')
  return side < 0 ? t('← Snarvei') : t('Snarvei →')
}

const marks = ['◇◇', '◆◇', '◆◆']

export function trialClock(run) {
  const { frame, best, splits } = run
  const ms = Math.round(frame.time * 1000)
  const i = splits.findLastIndex((v) => v != null)
  const delta = run.delta()
  const gap = $('gap')
  const skill = $('trialSkill')
  if (run.practice) {
    const { sector, friend } = run.practice
    if (skill.dataset.marks) delete skill.dataset.marks
    const elapsed = frame.phase === 'countdown' ? 0 : (splits[sector] ?? ms) - run.startMs
    $('place').textContent = seconds(elapsed, 2)
    const alternate = run.alternate
    const bonus = alternate === null ? routeName(run.goal) : alternate ? t('Nytt spor!') : t('Samme spor')
    skill.textContent = t('Øving · Etappe {0}', sector + 1) + ' · ' + bonus
    gap.textContent = frame.phase === 'countdown' || delta == null
      ? t('Mål · {0}', seconds(sectorTime(best.splits, sector)))
      : (friend ? t('Mot venn') : t('Mot beste')) + ' · ' + signed(delta)
    const at = ghostPosition(run)
    const length = frame.course.length
    $('practiceMark').style.left = (100 * length * at / intervals / (length + 36)) + '%'
    return
  }
  const count = Math.min(2, run.carves + run.shortcuts)
  const goal = t('Gull · 31 s') + ' ' + marks[count]
  if (skill.dataset.marks !== String(count)) skill.dataset.marks = String(count)
  const label = ms > medals[0]
    ? t('Skjær {0} · Snarveier {1}', run.carves, run.shortcuts)
    : count < 2 ? goal + ' · ' + t('Skjær eller snarvei') : goal
  if (skill.textContent !== label) skill.textContent = label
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
  const { best, splits, style, speed, pb, rank, sectors } = run.result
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
  $('vsBest').textContent = sectors ? t('Beste tid') : single?.friend ? t('Mot venn') : t('Mot beste')
  $('trialCopy').textContent = ''
  const table = $('trialTimes')
  table.replaceChildren()
  const current = run.trace()
  const reference = single?.reference ?? (pb ? current : best)
  // A record split can come from a slower complete run. Both the replay
  // and challenge buttons use its actual rolling start, never spliced times.
  const gaps = sectors?.map(({ ms }, i) => sectorTime(splits, i) - ms)
  const lost = gaps && Math.max(...gaps)
  const focus = single || time == null ? -1 : lost ? gaps.indexOf(lost) : mostToGain(splits)
  for (let i = 0; i < 3; i++) {
    if (single && i !== single.sector) continue
    const value = sectorTime(splits, i)
    const row = table.insertRow()
    const label = row.insertCell()
    label.textContent = t('Etappe {0}', i + 1)
    const fastest = sectors?.[i]
    if (reference && !single) {
      const start = document.createElement('button')
      start.textContent = t('Øv · {0}', i + 1)
      start.onclick = () => {
        const target = fastest && (fastest.tape !== reference.tape || fastest.version !== (reference.version ?? 2))
          ? challengeLine(run.frame.course, { id: 'solo', start: 0 }, { ...fastest, sector: i })
          : reference
        practice({ sector: i, reference: target ?? reference })
      }
      label.replaceChildren(start)
    }
    row.classList.toggle('focus', i === focus)
    row.insertCell().textContent = value == null ? '—' : seconds(value)
    const gap = row.insertCell()
    if (fastest) {
      gap.textContent = seconds(fastest.ms)
      if (fastest.ms === value) gap.className = 'quicker'
    } else if (value == null || !best) gap.textContent = '—'
    else {
      const delta = value - sectorTime(best.splits, i)
      gap.textContent = signed(delta)
      if (delta < 0) gap.className = 'quicker'
    }
    const share = row.insertCell()
    if (value == null) continue
    const link = document.createElement('button')
    link.textContent = t('Del')
    link.setAttribute('aria-label', fastest ? t('Del beste tid på etappe {0}', i + 1) : t('Del etappe {0}', i + 1))
    link.onclick = async () => {
      const target = fastest ?? current
      const url = sectorLink(location.href, run.frame.seed, i, target.tape, target.version)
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
    ? run.alternate && run.delta() < 0 && time != null
      ? t('Nytt spor og raskere tid!')
      : t('Slå den lilla markøren i et annet spor · {0}', routeName(run.goal))
    : focus < 0 ? '' : (lost
      ? t('Mest tid tapt på etappe {0}. Øv mot rekordsporet.', focus + 1)
      : t('Lengste etappe · {0}. Øv mot rekordsporet.', focus + 1))
  const score = t('Skjær {0} · Snarveier {1}', run.carves, run.shortcuts)
  const tip = run.carves + run.shortcuts < 2 ? t('Gull krever to merker på 31 s. Hvert skjær og hver snarvei gir ett.') :
    rank === 0 ? t('Del beste etappetid og utfordre en venn.') : t('Begge merker sikret. Slå 31 s for gull.')
  $('trialStats').textContent = single ? t('Mål · {0}', seconds(sectorTime(best.splits, single.sector))) :
    t('Toppfart {0} km/t · {1} stilpoeng', speed, style) + ' · ' + score + '. ' + tip
  board.hidden = false
  board.scrollTop = 0
  $('trialAgain').focus({ preventScroll: true })
}
