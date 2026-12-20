import { language, t } from '../i18n.js'
import { places } from './hud.js'
import { lines, record, canRisk, saveLine, pierBonus, sweep } from './mastery.js'

const $ = (id) => document.getElementById(id)
const points = (n) => n.toLocaleString(language) + ' p'
const labels = {
  combo: 'Øv på serien',
  shot: 'Øv på trikstreffet',
  finish: 'Øv på innspurten',
}
const extra = '+' + sweep.toLocaleString(language)
const tricks = '← Stokk i tårn · Vogn i bord →'

export function bindLines(board) {
  const shot = $('shot')
  const choice = $('shotChoice')
  const prompt = $('shotPrompt')
  const pier = [0, 1, 2, 3].map((count) => t('Kjelke → {0}/3 kasser', count) + ' · ' + t('Lokalt {0}', extra))
  const list = $('lineList')
  let last = -1
  function open() {
    const name = board.nickname()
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

  function result(run, goal, retry, name) {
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
    if (goal.riskAt) award = (goal.stars ? t('Trikstreff!') : t('Bom på trikstreffet')) + ' · ' + award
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
      line = goal.stars
        ? t('Trikstreff!') + ' ★★★'
        : run.s > 272
          ? t('Bom på trikstreffet')
          : '×4 · ' + t(tricks)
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

  return { open, result, update }
}
