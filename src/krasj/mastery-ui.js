import { language, t } from '../i18n.js'
import { places } from './hud.js'
import { OBJECTS } from './layout.js'
import {
  lines,
  record,
  canRisk,
  saveLine,
  pierBonus,
  sweep,
  shotHint,
  pinnedShot,
  pinShot,
} from './mastery.js'

const $ = (id) => document.getElementById(id)
const points = (n) => n.toLocaleString(language) + ' p'
const labels = {
  combo: 'Øv på serien',
  shot: 'Øv på trikstreffet',
  finish: 'Øv på innspurten',
}
const extra = '+' + sweep.toLocaleString(language)
const tricks = '← Stokk i tårn · Vogn i bord →'

const cart = OBJECTS.find((o) => o.zone === 'hotel' && o.kind === 'cart')
const table = OBJECTS.find((o) => o.zone === 'hotel' && o.kind === 'table')
const log = OBJECTS.find((o) => o.zone === 'mill' && o.kind === 'log' && o.s > 240)
const tower = OBJECTS.find((o) => o.zone === 'mill' && o.kind === 'tower')

export function bindLines(board, practice) {
  const shot = $('shot')
  const choice = $('shotChoice')
  const prompt = $('shotPrompt')
  const pier = [0, 1, 2, 3].map((count) => t('Kjelke → {0}/3 kasser', count) + ' · ' + t('Lokalt {0}', extra))
  const list = $('lineList')
  let last = -1
  function open() {
    const name = board.nickname()
    const pin = pinnedShot(name)
    const resume = $('savedApproach')
    resume.hidden = !pin
    if (pin) {
      resume.textContent = t('Øv fra lagret punkt · {0}', t(places[pin.zone] || 'Midten'))
      resume.onclick = () => {
        $('lines').close()
        practice(pin)
      }
    }
    let count = 0
    list.replaceChildren()
    lines.forEach((line, i) => {
      const { score, stars, duel } = record(name, i)
      const row = document.createElement('li')
      const path = document.createElement('span')
      const pb = document.createElement('b')
      path.textContent = line.map((zone) => t(places[zone])).join(' › ')
      pb.textContent = score ? '★'.repeat(stars) + ' ' + points(score) : '—'
      if (duel > score) {
        const side = document.createElement('small')
        side.textContent = t('Duell') + ' ' + points(duel)
        pb.append(side)
      }
      if (score) count++
      if (i === last) row.classList.add('latest')
      row.append(path, pb)
      list.append(row)
    })
    $('linesTitle').textContent = t('Mine linjer') + ' · ' + count + '/8'
    $('lines').showModal()
  }

  function result(run, goal, retry, name, inputs) {
    const saved = saveLine(name, run, goal)
    last = saved?.index ?? -1
    let award = ''
    if (goal.retry) award = t('Øving · ingen rekord')
    else if (saved) {
      award = saved.improved ? t('Ny linjerekord!') : t('Linjerekord') + ' ' + points(saved.score)
    } else award = t('Treff alle tre stoppene for å registrere linjen.')
    if (goal.retry?.kind === 'combo') {
      award = t(goal.saved ? 'Serien reddet!' : 'Serien brutt') + ' · ' + award
    }
    $('trickReview').hidden = !goal.riskAt
    if (goal.riskAt) {
      award = t(shotHint(goal, run.route[1])) + ' · ' + award
      const pin = $('pinShot')
      pin.hidden = !name || retry.kind !== 'shot' || !!goal.stars
      pin.disabled = false
      pin.textContent = t('Lagre øving')
      pin.onclick = () => {
        pinShot(name, inputs, retry, run.route[1])
        pin.disabled = true
        pin.textContent = t('Øving lagret')
      }
    }
    $('lineResult').textContent = '★'.repeat(goal.retry ? 0 : goal.stars) + ' ' + award
    const versus = $('pierDuel')
    const bonus = pierBonus(run, goal)
    // Lines are paired by the same first two landmarks, bell then pier.
    const opponent = saved && record(name, saved.index ^ 1)
    versus.hidden = !bonus && !opponent?.duel && !(saved && run.route[2] === 'pier')
    if (!versus.hidden) {
      const opponentName = run.route[2] === 'bell' ? places.pier : places.bell
      let line = t('Lokal bryggeduell') + ' · ' + points(run.score + bonus)
      if (bonus) line += ' (' + extra + ')'
      else if (run.route[2] === 'pier') line += ' · ' + t('{0}/3 kasser', goal.crates)
      if (opponent?.duel) {
        const challenge = run.score + bonus
        const comparison = challenge > opponent.duel ? ' > ' : challenge < opponent.duel ? ' < ' : ' = '
        line += comparison + t(opponentName) + ' ' + points(opponent.duel)
      }
      versus.textContent = line
    }
    $('practice').textContent = t(labels[retry.kind])
    $('showLines').textContent =
      t('Mine linjer') + ' · ' + lines.filter((_, i) => record(name, i).score).length + '/8'
  }

  function update(run, goal) {
    const finale = run.s >= 288 && run.route[2] !== 'bell'
    const visible = goal && (goal.retry || finale || (run.s < 288 && (goal.stars || goal.riskAt)))
    if (shot.hidden === !!visible) shot.hidden = !visible
    if (!visible) return
    const offer = canRisk(goal, run)
    if (choice.hidden === offer) choice.hidden = !offer
    let line = ''
    if (finale) line = pier[goal.crates]
    else if (offer) line = t(tricks)
    else if (goal.riskAt) {
      if (goal.stars) line = t(shotHint(goal, run.route[1])) + ' ★★★'
      else if (run.s > 272) line = t(shotHint(goal, run.route[1]))
      else if (run.s < 196 || Math.abs(run.x) < 4) line = '×4 · ' + t(tricks)
      else if (run.x < 0) line = t(goal.log ? 'Stokk truffet → tårn' : 'Stokk → tårn')
      else if (goal.rack) line = t('Stativ truffet → kasse')
      else line = t(goal.cart ? 'Vogn truffet → bord eller stativ' : 'Vogn → bord eller via stativ til kasse')
    } else if (!goal.retry) line = t('Stjerne sikret') + ' ★'
    if (goal.retry?.kind === 'combo') {
      line =
        run.tick < goal.retry.target
          ? t('Behold {0} på rad', goal.retry.lost)
          : t(goal.saved ? 'Serien reddet!' : 'Serien brutt')
    }
    if (goal.retry) line = t('Øving') + (line ? ' · ' + line : '')
    if (prompt.textContent !== line) prompt.textContent = line
  }

  const marks = $('shotMarks')
  const review = $('shotReview')
  function mark(run, goal, phase, project) {
    const active = goal?.riskAt && run.tick >= goal.riskAt
    const explain = phase === 'replay' && active && run.s >= 195 && run.s < 292
    if (review.hidden === !!explain) review.hidden = !explain
    if (explain) {
      const resolved = goal.trickAt ? run.tick >= goal.trickAt : run.s >= 260
      const text = resolved ? t(shotHint(goal, run.route[1])) : t(tricks)
      if (review.textContent !== text) review.textContent = text
    }
    const visible =
      active && (phase === 'run' || explain) && run.s >= 196 && run.s < 256 && Math.abs(run.x) >= 4
    if (marks.hidden === !!visible) marks.hidden = !visible
    if (!visible) return
    function place(marker, target) {
      const p = !run.broken[target.id] && project(target)
      if (marker.hidden === !!p) marker.hidden = !p
      if (p)
        marker.style.transform =
          'translate(' +
          Math.round(((p.x + 1) * innerWidth) / 2) +
          'px,' +
          Math.round(((1 - p.y) * innerHeight) / 2) +
          'px) translate(-50%,-120%)'
    }
    place(marks.firstElementChild, run.x < 0 ? log : cart)
    place(marks.lastElementChild, run.x < 0 ? tower : table)
  }
  return { open, result, update, mark }
}
