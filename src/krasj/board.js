import { courseBoard } from '../course-board.js'
import { language, t, translatePage } from '../i18n.js'
import { storage } from '../storage.js'
import { cacheProfile, currentProfile } from '../rewards.js'
import { nickname } from '../nickname.js'
import { confirmEmail, signIn } from '../email-verify.js'
import { initialWardrobe } from '../profile-api.js'
import { saveWardrobe } from '../wardrobe.js'
import { bindHabitResults } from '../habit-ui.js'
import '../email-verify.css'
import './board.css'

const { leaders, startRun, saveRun } = courseBoard('krasj2')
const original = courseBoard('krasj')
const $ = (id) => document.getElementById(id)
const points = (score) => score.toLocaleString(language) + ' p'
const key = (name, archive = false) =>
  (archive ? 'krasj-best-' : 'krasj2-best-') + name.normalize('NFKC').toLowerCase()
const best = (name, archive) => Number(storage.getItem(key(name, archive))) || 0
const localRecord = (name) => t('Lokal rekord · ') + points(best(name))

function dialog(id, html) {
  const panel = document.createElement('dialog')
  panel.id = id
  panel.className = 'scoreDialog'
  panel.setAttribute('aria-labelledby', id + 'Title')
  panel.innerHTML = html
  translatePage(panel)
  panel.querySelector('.dismiss').onclick = () => panel.close()
  document.body.append(panel)
  return panel
}

export function bindBoard() {
  const identity = dialog('player', `
    <form id="identity">
      <h2 id="playerTitle"><label for="nick">Navnet på skiløper</label></h2>
      <button type="button" class="dismiss" aria-label="Lukk">×</button>
      <input id="nick" required maxlength="16" autocomplete="nickname" autofocus
        aria-describedby="nameInfo nameError" spellcheck="false">
      <p id="nameInfo">Navnet vises på topplisten.</p>
      <p id="nameError" role="alert" hidden></p>
      <button id="confirm"></button>
      <button id="login" type="button">Logg inn</button>
    </form>`)
  const board = dialog('board', `
    <h2 id="boardTitle">Toppliste</h2>
    <button type="button" class="dismiss" aria-label="Lukk">×</button>
    <div class="periods">
      <button data-period="day">I dag</button>
      <button data-period="week">Denne uka</button>
      <button data-period="all">Alle tider</button>
      <button data-period="archive">Arkiv</button>
    </div>
    <p id="boardMessage" role="status"></p>
    <ol id="scores"></ol>`)

  let name = nickname(storage.getItem('nick')) || currentProfile()?.name || ''
  let active, score = 0, busy = false, request = 0
  const habits = bindHabitResults({ mode: 'krasj', getScore: () => score, path: '/krasj.html', version: '2' })
  function refresh() {
    $('name').hidden = false
    $('name').textContent = name || t('Velg navn')
    $('best').textContent = habits.target ? t('Slå ') + points(habits.target) : localRecord(name)
  }
  function choose(value) {
    const profile = currentProfile()
    if (profile && value !== profile.name) storage.setItem('lh-outfit-dirty', profile.id)
    storage.setItem('nick', value)
    name = value
    refresh()
    identity.close('ok')
  }
  const nick = $('nick')
  function validName() {
    const value = nickname(nick.value)
    if (!value) {
      nick.setCustomValidity(t('Bruk 1–16 tegn med minst én bokstav eller ett tall.'))
      nick.reportValidity()
    }
    return value
  }
  nick.oninput = () => {
    nick.setCustomValidity('')
    $('nameError').hidden = true
  }
  function edit(launch, error = '', online = false) {
    identity.returnValue = ''
    $('nameInfo').textContent = t(online ? 'Logg inn eller opprett en profil for å spille på nett.' : 'Navnet vises på topplisten.')
    nick.value = name
    nick.setCustomValidity('')
    $('nameError').textContent = error
    $('nameError').hidden = !error
    $('login').hidden = !!currentProfile()
    $('login').textContent = t('Logg inn')
    $('login').onclick = login
    $('confirm').textContent = t(online ? 'Opprett profil' : launch ? 'Kjør!' : 'Lagre navn')
    $('identity').onsubmit = (event) => {
      event.preventDefault()
      if (online) return register()
      const value = validName()
      if (value) choose(value)
    }
    identity.showModal()
    nick.select()
    return new Promise((resolve) => {
      identity.onclose = () => resolve(identity.returnValue === 'ok')
    })
  }
  async function login() {
    const profile = await signIn()
    if (profile === 'register') {
      $('login').textContent = t('Opprett profil')
      $('login').onclick = register
      nick.focus()
    } else if (profile) {
      cacheProfile(profile)
      saveWardrobe(profile.wardrobe)
      choose(profile.name)
    }
  }
  async function register() {
    const value = validName()
    if (!value) return
    const profile = await confirmEmail('register', { name: value, wardrobe: initialWardrobe() })
    if (profile) {
      cacheProfile(profile)
      choose(profile.name)
    }
  }
  $('name').onclick = () => edit(false)

  async function start() {
    if (busy || identity.open) return null
    busy = true
    try {
      if (!name && !(await edit(true))) return null
      while (true) {
        $('name').disabled = true
        const ticket = await startRun(name)
        if (!ticket.taken) return { ...ticket, name }
        if (!(await edit(true, ticket.error))) return null
      }
    } finally {
      $('name').disabled = busy = false
    }
  }
  function finish(ticket, inputs, run) {
    if (!ticket || !run.done || active === ticket) return
    active = ticket
    score = run.score
    const record = score > best(ticket.name)
    if (record) storage.setItem(key(ticket.name), String(score))
    refresh()
    $('resultBest').textContent = record ? t('Ny personlig rekord') : localRecord(ticket.name)
    $('saved').textContent = t('Lagrer på topplisten …')
    $('status').textContent = ''
    habits.show(score, record)
    // A previous run may still be waiting for a network retry.
    const saved = (text) => {
      if (ticket === active) $('saved').textContent = text
    }
    saveRun(ticket, inputs, run, saved).then(saved)
  }

  async function open(period = 'day') {
    if (typeof period !== 'string') period = 'day'
    const archive = period === 'archive'
    $('boardTitle').textContent = t(archive ? 'Krasj · Første løype' : 'Toppliste')
    const id = ++request
    $('scores').replaceChildren()
    $('boardMessage').textContent = t('Henter resultater …')
    for (const button of board.querySelectorAll('[data-period]'))
      button.setAttribute('aria-pressed', button.dataset.period === period)
    if (!board.open) board.showModal()
    board.scrollTop = 0
    try {
      const entries = archive ? await original.leaders('all') : await leaders(period)
      if (request !== id) return
      const empty = archive ? t('Ingen resultater i arkivet.') : t('Ingen resultater ennå. Bli den første!')
      const archivedBest = archive && best(name, true)
      $('boardMessage').textContent = archivedBest
        ? t('Lokal rekord · ') + points(archivedBest)
        : entries.length ? '' : empty
      for (const entry of entries) {
        const row = document.createElement('li')
        row.value = entry.rank
        row.classList.toggle('me', key(entry.name) === key(name))
        const label = document.createElement('span')
        label.textContent = entry.name
        const value = document.createElement('strong')
        value.textContent = points(entry.score)
        row.append(label, value)
        $('scores').append(row)
      }
    } catch (err) {
      if (id === request) $('boardMessage').textContent = err.message
    }
  }
  for (const button of board.querySelectorAll('[data-period]')) button.onclick = () => open(button.dataset.period)
  board.onclose = () => {
    request++
    if (location.hash.startsWith('#toppliste')) history.replaceState(null, '', location.pathname + location.search)
  }
  refresh()
  if (location.hash === '#toppliste' || location.hash === '#toppliste-stille') open()
  return { start, finish, open, refresh, nickname: () => name, joinProfile: () => edit(false, '', true) }
}
