import { decimal, t } from '../i18n.js'
import { METRE } from '../physics.js'
import { shotAt } from './highlights.js'

export function duration(ms) {
  const n = Math.round(ms)
  return (
    Math.floor(n / 60000) +
    ':' +
    String(Math.floor(n / 1000) % 60).padStart(2, '0') +
    decimal +
    String(n % 1000).padStart(3, '0')
  )
}

// Always include the local skier, even outside the top two. Split-screen
// players keep their screen sides. Only water contact decides the race.
export function comparison(riders, myId) {
  const order = [...riders].sort(
    (a, b) => (a.finish ?? Infinity) - (b.finish ?? Infinity) || b.s - a.s,
  )
  const [first, second] = order
  const me = order.find((r) => r.id === myId)
  const pair = myId == null ? riders : [first, me && me !== first ? me : second].filter(Boolean)
  const title = first?.finish == null
    ? t('Ingen i fjorden')
    : first.finish === second?.finish
      ? t('Delt seier!')
      : first === me ? t('Du vant!') : first.name + t(' vant!')
  return { pair, title }
}

export function scoreTable(riders, myId, compact = false) {
  const { pair } = comparison(riders, myId)
  const table = document.createElement('table')
  table.className = 'race-scores'
  table.setAttribute('aria-label', t('Løpet i tall'))
  const header = table.createTHead().insertRow()
  function label(row, text, scope) {
    const cell = document.createElement('th')
    cell.scope = scope
    cell.textContent = text
    row.append(cell)
    return cell
  }
  label(header, t('Løpet i tall'), 'col')
  for (const r of pair) {
    const name = label(header, r.id === myId ? t('Du') : r.name, 'col')
    name.style.setProperty('--dye', r.color)
  }
  const body = table.createTBody()
  function stat(key, title, format) {
    const row = body.insertRow()
    label(row, title, 'row')
    const value = (r) => key === 'finish' ? r.finish : r.stats[key]
    const best = key === 'finish'
      ? Math.min(...riders.map((r) => r.finish ?? Infinity))
      : Math.max(...riders.map(value))
    for (const r of pair) {
      const n = value(r)
      const cell = row.insertCell()
      cell.textContent = n == null ? t('Brutt') : format(n)
      if (n > 0 && n === best) cell.className = 'best'
    }
  }
  const points = (n) => n + t(' p')
  if (compact || myId != null) stat('finish', t('Tid'), duration)
  stat('style', t('Stil'), points)
  stat('splash', t('Plask'), points)
  stat('fall', t('Villeste fall'), points)
  stat('speed', t('Toppfart'), (n) => n + t(' km/t'))
  stat('jump', t('Lengste hopp'), (n) => (n * METRE).toFixed(2).replace('.', decimal) + ' m')
  if (!compact) {
    stat('spin', t('Mest rotasjon'), (n) => n + '°')
    stat('rocks', t('Steintreff'), String)
  }
  return table
}

// Leave at least eight seconds of the room's 15 s vote window. The
// presentation never advances a simulation or sends ready/rematch input.
export function recapPlan(shots, reduced, remaining = Infinity) {
  const scores = 2.45
  const hold = 0.55
  const budget = remaining - 8
  if (budget < scores) return null
  const clip = shots.find((s) => s.kind === 'finish') ?? shots[0]
  if (!clip || reduced || hold + clip.duration + scores > budget)
    return { clip: null, hold: 0, summary: 0, end: scores }
  const summary = hold + clip.duration
  return { clip, hold, summary, end: summary + scores }
}

export function createRecap(dialog, reduced) {
  const skip = dialog.querySelector('button')
  const caption = dialog.querySelector('.recap-caption')
  const board = dialog.querySelector('.recap-board')
  const progress = dialog.querySelector('i')
  let plan, started

  function close() {
    plan = null
    dialog.close()
  }
  skip.onclick = close
  dialog.oncancel = close
  function stage(elapsed) {
    const phase = elapsed < plan.hold ? 'finish' : elapsed < plan.summary ? 'replay' : 'scores'
    if (dialog.dataset.stage !== phase) {
      dialog.dataset.stage = phase
      caption.hidden = phase !== 'replay'
      board.hidden = phase !== 'scores'
      skip.firstElementChild.textContent = phase === 'scores' ? t('Vis resultat') : t('Hopp over')
    }
  }
  function start(state, shots, myId) {
    plan = recapPlan(shots, reduced.matches, myId == null ? Infinity : state.remaining)
    if (!plan) return
    started = performance.now()
    caption.lastElementChild.textContent = plan.clip?.title ?? ''
    board.querySelector('h2').textContent = comparison(state.riders, myId).title
    board.querySelector('table').replaceWith(scoreTable(state.riders, myId, true))
    stage(0)
    progress.style.transform = 'scaleX(0)'
    dialog.showModal()
  }
  function draw(now, view) {
    if (!plan) return false
    const elapsed = Math.max(0, (now - started) / 1000)
    if (elapsed >= plan.end || (reduced.matches && plan.clip)) {
      close()
      return false
    }
    stage(elapsed)
    if (!reduced.matches) progress.style.transform = 'scaleX(' + elapsed / plan.end + ')'
    if (dialog.dataset.stage !== 'replay') return false
    const shot = shotAt(plan.clip, elapsed - plan.hold)
    view.draw(shot.frame, shot.clip.focusId, 'results', shot.clip)
    return true
  }
  return { start, close, draw }
}
