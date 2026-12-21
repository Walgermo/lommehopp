// Leaderboards and the player name: board tabs, score submission, falls and today's best.

import { t as tr } from '../i18n.js'
import { setupProfile } from '../profile.js'
import { storage } from '../storage.js'
import { saveRun, transfer } from '../ranking.js'
import { showFall, boardLine } from '../results.js'
import { nickname } from '../nickname.js'
import { mountainName, validSeed } from '../freeride.js'
import { session } from './session.js'
import { $, all } from './dom.js'
import {
  endless,
  sport,
  currentBoard,
  competition,
  rankingQuery,
  fallQuery,
  metres,
  clock,
} from './discipline.js'
import { clear } from './controls.js'
import { game } from './context.js'
import { requestStart } from './run.js'

export let boardMode = 'normal'
export function setBoard(type, period = 'day') {
  boardMode = type
  for (const el of all('[data-board]')) el.setAttribute('aria-pressed', String(el.dataset.board === type))
  document.querySelector('#board small').textContent =
    type === 'fall'
      ? tr('Beste fall per navn · Norsk tid')
      : type === 'legacy'
        ? tr('Tidligere hopp mangler stil- og vinddata.')
        : type === 'distance'
          ? tr('Lengste landede hopp per navn · Norsk tid')
          : sport === 'race'
            ? tr('Beste tid per navn · Norsk tid')
            : tr('Beste poengsum per navn · Norsk tid')
  loadBoard(period)
}
export let startAfterName = false
export function showPlayer() {
  $('editPlayer').textContent = session.playerName
    ? session.playerName + tr(' · Endre navn')
    : tr('Velg navn')
}
export function askName(startNow) {
  clear()
  startAfterName = startNow
  const field = $('nick')
  field.value = session.playerName
  field.setCustomValidity('')
  $('submit').textContent = startNow ? tr('Start runden') : tr('Bruk navnet')
  $('player').showModal()
  if (!game.touch.matches) {
    field.focus()
    field.select()
  }
}
export function fitKeyboard() {
  const view = window.visualViewport
  if (!view || !game.touch.matches) return
  $('player').style.setProperty('--keys-top', view.offsetTop + 'px')
  $('player').style.setProperty('--keys-height', view.height + 'px')
}
export let mountainScope
export let request = 0,
  selectedPeriod
export async function loadBoard(period) {
  if (period !== selectedPeriod) mountainScope.value = period === 'day' ? 'current' : 'all'
  selectedPeriod = period
  const token = ++request,
    box = $('rows')
  all('[data-tab]').forEach((el) => el.setAttribute('aria-pressed', el.dataset.tab === period))
  mountainScope.hidden = sport !== 'tur' || boardMode === 'fall'
  const combined = !mountainScope.hidden && mountainScope.value === 'all'
  $('boardCourse').textContent =
    boardMode === 'fall'
      ? tr('Beste fall · Alle grener')
      : boardMode === 'legacy'
        ? tr('Hagehoppet · Tidligere lengderekorder')
        : combined
          ? tr('Frikjøring')
          : currentBoard.course
  let query = combined ? '?sport=tur&scope=all' : rankingQuery
  if (boardMode === 'distance') query = (combined ? query : competition) + '&scoring=distance'
  else if (boardMode === 'fall') query = fallQuery
  else if (boardMode === 'legacy') query = competition
  $('listCount').textContent = ''
  box.textContent = tr('Henter resultater …')
  try {
    const res = await fetch('/api/scores?period=' + period + query.replace('?', '&'), {
      cache: 'no-store',
    })
    if (!res.ok) throw Error()
    const { scores, playersToday, players } = await res.json()
    if (token !== request) return
    if (combined && Number.isInteger(players))
      $('boardCourse').textContent =
        tr('Frikjøring · ') + players + (players === 1 ? tr(' spiller') : tr(' spillere'))
    $('listCount').textContent = Number.isInteger(playersToday)
      ? tr('På denne listen i dag: ') + playersToday
      : ''
    box.scrollTop = 0
    box.textContent = scores.length
      ? ''
      : boardMode === 'fall'
        ? tr('Ingen fall ennå.')
        : boardMode === 'legacy'
          ? tr('Ingen tidligere hopp i denne perioden.')
          : sport === 'jump' || boardMode === 'distance'
            ? tr('Ingen hopp ennå. Sett den første rekorden!')
            : sport !== 'race'
              ? tr('Sett den første poengrekorden!')
              : tr('Ingen tider ennå. Bli den første i mål!')
    const nick = session.playerName.toLowerCase()
    let rank = 0
    scores.forEach(({ name, ms, details, seed }, i) => {
      if (ms !== scores[i - 1]?.ms) rank = i + 1
      const row = document.createElement('div')
      row.className = 'row'
      row.innerHTML = '<b></b><span></span><strong></strong>'
      row.firstChild.textContent = rank + '.'
      row.children[1].textContent = name
      if (nick === name.toLowerCase()) {
        row.classList.add('mine')
        row.children[1].title = tr('Din skiløper')
      }
      row.lastChild.textContent =
        boardMode === 'legacy' || boardMode === 'distance'
          ? metres(ms)
          : boardMode === 'fall'
            ? ms + ' p'
            : clock(ms, sport)
      if (combined && validSeed(seed)) {
        const hill = document.createElement('span')
        hill.className = 'mountainName'
        hill.textContent = mountainName(seed) + ' · ' + seed
        row.append(hill)
      }
      if (details) boardLine(row, details, boardMode === 'fall')
      box.append(row)
    })
  } catch {
    if (request === token)
      box.textContent = tr('Fikk ikke kontakt med topplisten. Velg en periode for å prøve igjen.')
  }
}
export function openBoard() {
  clear()
  selectedPeriod = undefined
  document.querySelector('[data-board=normal]').textContent =
    sport === 'jump' ? tr('Hoppoeng') : sport === 'race' ? tr('Fjellside') : tr('Frikjøring')
  document.querySelector('[data-board=legacy]').hidden = sport !== 'jump'
  document.querySelector('[data-board=distance]').hidden = sport !== 'tur'
  $('board').showModal()
  showToday()
  $('board').scrollTop = 0
  setBoard(session.mode === 'result' && !$('crashScore').hidden ? 'fall' : 'normal')
}
export function refreshBoard() {
  showToday()
  loadBoard(document.querySelector('[data-tab][aria-pressed=true]').dataset.tab)
}
export async function showToday() {
  const stats = $('todayStats')
  try {
    const res = await fetch('/api/scores?stats=today', { cache: 'no-store' })
    if (!res.ok) throw Error()
    const { rounds, players, partial } = await res.json()
    const modes = ['race', 'jump', 'tur', 'park', 'pond', 'krasj']
    const total = modes.reduce((sum, mode) => sum + (rounds[mode] ?? 0), 0)
    $('todaySummary').textContent =
      tr('Hele spillet i dag · ') +
      players +
      (players === 1 ? tr(' spiller') : tr(' spillere')) +
      ' · ' +
      total +
      (total === 1 ? tr(' runde') : tr(' runder'))
    for (const mode of modes) $(mode + 'Count').textContent = rounds[mode] ?? 0
    $('statsNote').textContent =
      tr('Alle grener · Norsk tid') + (partial ? tr(' · Delvis historikk fra før oppdateringen') : '')
    stats.hidden = false
  } catch {
    stats.hidden = true
  }
}
export function saveResult(query, message, retry) {
  const id = session.attempt
  $(retry).hidden = true
  const body = JSON.stringify({
    name: session.runName,
    start: session.start,
    inputs: session.inputs,
    model: session.selectedModel,
    ticks: endless ? session.frames.length : undefined,
  })
  return saveRun(session.authorization, query, body, (resume) => {
    if (id !== session.attempt) return
    $(message).textContent = tr('Venter på nett · prøver igjen automatisk')
    $(retry).hidden = false
    $(retry).onclick = () => {
      $(retry).hidden = true
      $(message).textContent = tr('Lagrer …')
      resume()
    }
  }).finally(() => {
    if (id === session.attempt) $(retry).hidden = true
  })
}
export async function registerFall() {
  const id = session.attempt
  $('fallRank').textContent = tr('Beregner fallpoeng …')
  try {
    const data = await saveResult(fallQuery, 'fallRank', 'retryFall')
    if (id !== session.attempt) return
    if (!data.details) throw Error(tr('Kunne ikke lagre fallet.'))
    if (data.podium && !session.replay) session.podium = data.podium
    session.fallDetails = data.details
    if ($('results').open) showFall(session.fallDetails, endless)
    $('fallRank').textContent = data.pending
      ? tr('Fallet venter på kontroll')
      : tr('Lagret · Beste fall · Nr. ') + data.rank + tr(' gjennom tidene →')
    if ($('board').open) refreshBoard()
  } catch (error) {
    if (id !== session.attempt) return
    $('fallRank').textContent = error.constructor === Error ? error.message : tr('Ikke lagret · Beste fall →')
  }
}
export async function sendScore() {
  const id = session.attempt
  const unchanged = tr('Lagret · Dagens beste for ') + session.runName + tr(' står fortsatt.')
  $('message').textContent = tr('Kontrollerer resultatet …')
  try {
    const data = await saveResult(rankingQuery, 'message', 'retryScore')
    if (id === session.attempt && data.podium && !session.replay)
      session.podium = session.podium ? Math.min(session.podium, data.podium) : data.podium
    if (data.pending) {
      if (id === session.attempt) $('message').textContent = tr('Resultatet venter på kontroll.')
      return
    }
    if ($('board').open) refreshBoard()
    if (id === session.attempt)
      $('message').textContent =
        data.improved === false
          ? data.jumpImproved
            ? tr('Nytt lengste hopp i dag · Lagret')
            : unchanged
          : tr('Lagret · ') + data.name + tr(' · Nr. ') + data.rank + tr(' gjennom tidene')
  } catch (error) {
    if (id !== session.attempt) return
    $('message').textContent =
      error.constructor === Error
        ? error.message
        : tr('Resultatet ble ikke lagret. Sjekk nettet og prøv igjen.')
  }
}

export function bindBoard() {
  session.fallDetails = null
  for (const el of all('[data-board]'))
    el.onclick = () =>
      setBoard(
        el.dataset.board,
        el.dataset.board === 'legacy'
          ? 'all'
          : document.querySelector('[data-tab][aria-pressed=true]').dataset.tab,
      )
  transfer(() => $('save').requestSubmit())
  session.playerName = nickname(storage.getItem('nick'))
  showPlayer()
  setupProfile((value) => {
    session.playerName = value
    showPlayer()
  })
  $('editPlayer').onclick = () => askName(false)
  $('nick').oninput = () => $('nick').setCustomValidity('')
  $('save').onsubmit = (e) => {
    e.preventDefault()
    const name = nickname($('nick').value)
    if (!name) {
      $('nick').setCustomValidity(
        tr(
          'Bruk 1–16 tegn med minst én bokstav eller ett tall. Mellomrom, punktum, bindestrek og understrek er tillatt.',
        ),
      )
      $('nick').reportValidity()
      return
    }
    session.playerName = name
    storage.setItem('nick', name)
    dispatchEvent(new Event('playernamechange'))
    showPlayer()
    $('nick').blur()
    $('player').close()
    if (startAfterName) requestStart()
    else if ($('board').open) loadBoard(document.querySelector('[data-tab][aria-pressed=true]').dataset.tab)
  }
  $('player').addEventListener('toggle', fitKeyboard)
  window.visualViewport?.addEventListener('resize', fitKeyboard)
  window.visualViewport?.addEventListener('scroll', fitKeyboard)
  mountainScope = $('mountainScope')
  mountainScope.onchange = () => loadBoard(selectedPeriod)
  all('[data-tab]').forEach((b) => (b.onclick = () => loadBoard(b.dataset.tab)))
  $('leaders').onclick = $('ranking').onclick = openBoard
  $('fallRank').onclick = () => $('ranking').click()
}
