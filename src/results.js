import { formatPoints } from './jump-score.js'

const el = (id) => document.getElementById(id)
const distance = (cm) => (cm / 100).toFixed(2).replace('.', ',') + ' m'
const signed = (n) => (n > 0 ? '+' : '') + formatPoints(n).replace('-', '−')
const stat = (label, text) => {
  const cell = document.createElement('div')
  cell.textContent = label
  const b = document.createElement('b')
  b.textContent = text
  cell.append(b)
  return cell
}

export function showJump(score) {
  el('marks').hidden = !score
  if (!score) return
  el('pointsSplit').replaceChildren(
    stat('Lengde', formatPoints(score.distance)),
    stat('Stil', formatPoints(score.style)),
    stat('Vind', signed(score.wind)),
  )
  const judges = score.marks.map((mark, i) => {
    const dropped = score.dropped.includes(i)
    const cell = document.createElement(dropped ? 's' : 'b')
    cell.textContent = formatPoints(mark)
    cell.setAttribute(
      'aria-label',
      'Dommer ' + (i + 1) + ', ' + cell.textContent + (dropped ? ', strøket' : ''),
    )
    cell.style.setProperty('--i', i)
    return cell
  })
  el('judges').replaceChildren(...judges)
}

export function showFall(score, free) {
  el('headBonus').hidden = !score?.headFirst
  if (!score) {
    el('fallTitle').textContent = 'Fallpoeng'
    el('fallData').replaceChildren()
    return
  }
  if (!free) {
    el('resultTitle').textContent = score.total + ' fallpoeng'
  }
  el('fallTitle').textContent = free
    ? score.total + ' fallpoeng'
    : score.headFirst
      ? score.base + ' grunnpoeng'
      : score.degrees >= 360
        ? 'Rundkast!'
        : 'Fallet i tall'
  el('fallData').replaceChildren(
    stat('Fallengde', distance(score.cm)),
    stat('Støt', (score.speed / 10).toFixed(1).replace('.', ',') + ' km/t'),
    stat('Rotasjon', score.degrees + '°'),
  )
}

export function boardLine(row, details, fall) {
  const line = document.createElement('div')
  line.className = 'breakdown'
  line.textContent = fall
    ? [
        details.course,
        distance(details.cm),
        details.degrees + '°',
        ...(details.headFirst ? ['Hodestups ×1,5'] : []),
      ].join(' · ')
    : [distance(details.cm), 'Stil ' + formatPoints(details.style), 'Vind ' + signed(details.wind)].join(
        ' · ',
      )
  row.append(line)
}
