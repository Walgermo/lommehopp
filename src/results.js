import { decimal, t as tr } from './i18n.js'
import { formatPoints as score } from './jump-score.js'
const formatPoints = (value) => score(value, decimal)

const el = (id) => document.getElementById(id)
const distance = (cm) => (cm / 100).toFixed(2).replace('.', decimal) + ' m'
const signed = (n) => (n > 0 ? '+' : '') + formatPoints(n).replace('-', '−')
const stat = (label, text) => {
  const cell = document.createElement('div')
  cell.textContent = label
  const b = document.createElement('b')
  b.textContent = text
  cell.append(b)
  return cell
}

// Keep the final score in the heading for screen readers and instant film
// export. Only its painted value counts up, on the game's existing clock.
const reveal = 940,
  duration = 650
let tally
export function updateTally(now, reduced) {
  if (!tally) return
  const title = el('resultTitle')
  tally.start ??= now
  const t = (now - tally.start - reveal) / duration
  if (reduced || t >= 1) {
    title.removeAttribute('data-count')
    title.removeAttribute('aria-label')
    tally = null
    return true
  } else if (t >= 0) {
    const value = Math.floor(tally.total * (1 - (1 - t) ** 2))
    title.dataset.count = formatPoints(value) + ' p'
  }
}

export function showJump(score, reduced) {
  updateTally(0, true)
  el('marks').hidden = !score
  if (!score) return
  if (!reduced) {
    const title = el('resultTitle')
    title.setAttribute('aria-label', title.textContent)
    title.dataset.count = '– p'
    el('results').style.setProperty('--total-at', reveal + duration + 'ms')
    tally = { total: score.total }
  }
  el('pointsSplit').replaceChildren(
    stat(tr('Lengde'), formatPoints(score.distance)),
    stat(tr('Stil'), formatPoints(score.style)),
    stat(tr('Vind'), signed(score.wind)),
  )
  const judges = score.marks.map((mark, i) => {
    const dropped = score.dropped.includes(i)
    const cell = document.createElement(dropped ? 's' : 'b')
    cell.textContent = formatPoints(mark)
    cell.setAttribute(
      'aria-label',
      tr('Dommer ') + (i + 1) + ', ' + cell.textContent + (dropped ? tr(', strøket') : ''),
    )
    cell.style.setProperty('--i', i)
    return cell
  })
  el('judges').replaceChildren(...judges)
}

export function showFall(score, free) {
  el('fallAir').hidden = score?.airBonus == null
  el('headBonus').hidden = !score?.headFirst
  if (!score) {
    el('fallTitle').textContent = tr('Fallpoeng')
    el('fallData').replaceChildren()
    return
  }
  if (!free) {
    el('resultTitle').textContent = score.total + tr(' fallpoeng')
  }
  el('fallTitle').textContent = free
    ? score.total + tr(' fallpoeng')
    : score.headFirst
      ? score.base + tr(' grunnpoeng')
      : score.degrees >= 360
        ? tr('Rundkast!')
        : tr('Fallet i tall')
  if (score.airBonus != null)
    el('fallAir').replaceChildren(
      stat(tr('Maks høyde'), score.heightCm + ' cm'),
      stat(tr('I lufta'), score.airCm + ' cm'),
      stat(tr('Luftbonus'), '+' + score.airBonus + ' p'),
    )
  el('fallData').replaceChildren(
    stat(tr('Fallengde'), distance(score.cm)),
    stat(tr('Støt'), (score.speed / 10).toFixed(1).replace('.', decimal) + tr(' km/t')),
    stat(tr('Rotasjon'), score.degrees + '°'),
  )
}

export function boardLine(row, details, fall) {
  const line = document.createElement('div')
  line.className = 'breakdown'
  line.textContent = fall
    ? [
        tr(details.course),
        distance(details.cm),
        details.degrees + '°',
        ...(details.airBonus
          ? [
              tr('Høyde ') + details.heightCm + ' cm',
              tr('I lufta ') + details.airCm + ' cm',
              '+' + details.airBonus + ' p',
            ]
          : []),
        ...(details.headFirst ? [tr('Hodestups ×1,5')] : []),
      ].join(' · ')
    : [
        distance(details.cm),
        tr('Stil ') + formatPoints(details.style),
        tr('Vind ') + signed(details.wind),
      ].join(' · ')
  row.append(line)
}
