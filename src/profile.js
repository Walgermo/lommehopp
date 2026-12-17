import './profile.css'
import { playableWardrobe, playable } from './wardrobe-play.js'
import { storage, sessionOnly } from './storage.js'
import { player } from './ranking.js'
import { currentProfile, cacheProfile, forgetProfile } from './rewards.js'
import { disciplines, dailyGoal, colorsFor } from './goals.js'
import { nickname } from './nickname.js'
import { readWardrobe, saveWardrobe, palette } from './wardrobe.js'

const $ = (id) => document.getElementById(id)
const status = (text) => {
  $('profileStatus').textContent = text
}
const playerKey = 'lh-player-v1'
const dirty = 'lh-outfit-dirty'
const oslo = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Oslo' })
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

async function request(action, body = {}, key = player()) {
  const response = await fetch('/api/profile', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, ...body }),
    signal: AbortSignal.timeout(8500),
  })
  const data = await response.json()
  if (!response.ok) throw Object.assign(Error(data.error), { status: response.status })
  return data.profile
}

// After deletion, keep local designs but only register colors available to a new player.
function initialWardrobe() {
  const wardrobe = playableWardrobe()
  wardrobe.slots = wardrobe.slots.map((item) => item && playable(item))
  return wardrobe
}

function render() {
  const profile = currentProfile()
  const day = oslo.format(new Date())
  const mode = dailyGoal(day)
  $('profileTitle').textContent = profile?.name || 'Spillerprofil'
  $('profileDay').textContent = profile?.last === day ? '✓ Dagens utfordring fullført' : 'Dagens utfordring'
  $('profileGoal').textContent = 'Få et godkjent resultat i ' + disciplines[mode]
  $('guestPanel').hidden = !!profile
  $('accountPanel').hidden = !profile
  if (!profile) return
  const records = $('profileRecords')
  records.replaceChildren()
  for (const [sport, name] of Object.entries(disciplines)) {
    const value = profile.best[sport]
    const row = document.createElement('div')
    const score = document.createElement('b')
    score.textContent = !value
      ? '–'
      : sport === 'race'
        ? (value / 1000).toFixed(3).replace('.', ',') + ' s'
        : (sport === 'jump' ? value / 10 : value).toLocaleString('nb-NO') + ' p'
    row.append(name, score)
    records.append(row)
  }
  const colors = $('profileColors')
  colors.replaceChildren()
  const unlocked = colorsFor(profile)
  const count = Object.keys(profile.best).length
  for (const [id, label, goal] of [
    [8, 'Nordlys', 'Første resultat'],
    [9, 'Midnatt', Math.min(3, count) + '/3 grener'],
    [10, 'Gull', Math.min(3, profile.days) + '/3 dagsmål'],
  ]) {
    const row = document.createElement('div')
    const swatch = document.createElement('i')
    swatch.style.background = palette[id]
    const text = document.createElement('span')
    text.textContent = unlocked.includes(id) ? '✓ Låst opp' : goal
    row.append(swatch, label, text)
    colors.append(row)
  }
}

export function setupProfile(showName) {
  const dialog = $('profileDialog')
  let syncing = false,
    applying = false,
    conflict,
    timer
  const name = () => nickname(storage.getItem('nick'))
  function setName(value) {
    storage.setItem('nick', value)
    showName(value)
  }
  function apply(profile) {
    applying = true
    storage.setItem(dirty, '')
    cacheProfile(profile)
    setName(profile.name)
    if (!same(readWardrobe(), profile.wardrobe)) saveWardrobe(profile.wardrobe)
    applying = false
    render()
  }
  function resetStatus() {
    conflict = null
    $('syncAgain').hidden = $('useCloud').hidden = $('useLocal').hidden = true
    status('')
  }
  async function sync() {
    const active = currentProfile()
    if (!active || syncing || conflict) return
    if (!navigator.onLine) {
      status('Frakoblet. Endringene beholdes lokalt.')
      return
    }
    syncing = true
    const saving = storage.getItem(dirty) === active.id
    const wardrobe = readWardrobe()
    const oldName = name()
    try {
      const remote = saving
        ? await request('save', {
            id: active.id,
            version: active.version,
            wardrobe,
            name: oldName || active.name,
          })
        : await request('read')
      if (currentProfile()?.id !== active.id) return
      if (remote.id !== active.id) throw Object.assign(Error('Profilen er erstattet.'), { status: 404 })
      resetStatus()
      if (
        storage.getItem(dirty) === active.id &&
        (!saving || !same(readWardrobe(), wardrobe) || name() !== oldName)
      ) {
        if (saving) cacheProfile({ ...currentProfile(), version: remote.version })
        timer = setTimeout(sync, 250)
        return
      }
      apply(remote)
      if (storage.getItem('lh-sync-error')) {
        status('En runde ble lagret på topplisten, men kunne ikke synkroniseres med profilen.')
        storage.setItem('lh-sync-error', '')
      }
    } catch (err) {
      if (currentProfile()?.id !== active.id) return
      if (err.status === 404) {
        leave()
        render()
        status('Profilen ble ikke funnet. Du fortsetter som gjest.')
      } else if (err.status === 409 && saving) {
        const remote = await request('read').catch(() => null)
        if (
          remote?.id === active.id &&
          remote.version !== active.version &&
          currentProfile()?.id === active.id
        ) {
          if (same(readWardrobe(), remote.wardrobe) && name() === remote.name) return apply(remote)
          conflict = remote
          status('To enheter har endret utstyret eller navnet. Velg hvilken versjon du vil beholde.')
          $('useCloud').hidden = $('useLocal').hidden = false
        } else {
          status(err.message)
          $('syncAgain').hidden = false
        }
      } else {
        status(err.status ? err.message : 'Kunne ikke synkronisere. Du kan fortsette lokalt.')
        $('syncAgain').hidden = false
      }
    } finally {
      syncing = false
    }
  }
  function changed() {
    const active = currentProfile()
    if (!active || applying) return
    storage.setItem(dirty, active.id)
    clearTimeout(timer)
    timer = setTimeout(sync, 300)
  }
  $('syncAgain').onclick = sync
  $('useCloud').onclick = () => {
    apply(conflict)
    resetStatus()
  }
  $('useLocal').onclick = () => {
    cacheProfile({ ...currentProfile(), version: conflict.version })
    resetStatus()
    sync()
  }
  window.addEventListener('online', sync)
  window.addEventListener('wardrobechange', changed)
  window.addEventListener('profilechange', render)
  window.addEventListener('playernamechange', changed)
  $('openProfile').onclick = () => {
    render()
    if (!currentProfile()) {
      resetStatus()
      $('profileName').value = name()
    }
    dialog.showModal()
    dialog.scrollTop = 0
    sync()
  }
  $('stayGuest').onclick = () => dialog.close()
  dialog.addEventListener('close', () => {
    for (const el of dialog.querySelectorAll('details')) el.open = false
    $('profileCode').value = $('backupText').value = ''
    $('backupText').hidden = true
  })
  let revision = 0
  dialog.addEventListener('close', () => revision++)
  async function connect(event, restore) {
    event.preventDefault()
    const run = ++revision
    const key = restore ? $('profileCode').value.trim() : player()
    if (!/^[0-9a-f]{64}$/.test(key)) return status('Sjekk spillerkoden.')
    const given = nickname($('profileName').value)
    if (!restore && !given) return status('Skriv inn et spillernavn på 1–16 tegn.')
    const buttons = dialog.querySelectorAll('form button')
    buttons.forEach((b) => (b.disabled = true))
    status('Henter profil …')
    try {
      const profile = restore
        ? await request('read', {}, key)
        : await request('register', { name: given, wardrobe: initialWardrobe() })
      if (run !== revision) return
      if (
        restore &&
        key !== storage.getItem(playerKey) &&
        (storage.getItem(playerKey) || readWardrobe().outfit || readWardrobe().slots.some(Boolean)) &&
        !confirm('Erstatt lokal spiller og utstyr på denne enheten? Ta vare på den gamle spillerkoden først.')
      )
        return status('')
      storage.setItem(playerKey, key)
      apply(profile)
      $('profileCode').value = ''
      status(
        sessionOnly(playerKey)
          ? 'Kun lagret i fanen. Kopier spillerkoden før du lukker den.'
          : restore
            ? 'Profilen er hentet.'
            : 'Profilen er klar. Kopier spillerkoden nå.',
      )
      dialog.scrollTop = 0
      $('backupProfile').focus({ preventScroll: true })
    } catch (err) {
      if (run === revision)
        status(err.status ? err.message : 'Ingen kontakt med profilen. Du kan spille som gjest.')
    } finally {
      buttons.forEach((b) => (b.disabled = false))
    }
  }
  $('registerForm').onsubmit = (e) => connect(e, false)
  $('retrieveProfile').onsubmit = (e) => connect(e, true)
  $('backupProfile').onclick = async () => {
    try {
      await navigator.clipboard.writeText(player())
      status('Koden er kopiert. Oppbevar den privat.')
    } catch {
      const output = $('backupText')
      output.hidden = false
      output.value = player()
      output.select()
      status('Kopier den markerte koden manuelt.')
    }
  }
  function leave() {
    clearTimeout(timer)
    forgetProfile()
    storage.setItem(dirty, '')
    storage.setItem('lh-sync-error', '')
    resetStatus()
    render()
  }
  $('logoutProfile').onclick = () => {
    if (storage.getItem(dirty)) return status('Synkroniser utstyret før du logger ut.')
    if (!confirm('Har du tatt vare på spillerkoden? Du trenger den for å logge inn igjen.')) return
    leave()
    storage.setItem(playerKey, '')
    setName('')
    saveWardrobe(null)
    $('profileName').value = ''
    dialog.close()
  }
  $('deleteProfile').onclick = async () => {
    const id = currentProfile().id
    if (
      !confirm(
        'Slette profilen med utstyr og progresjon permanent? Lokale hoppere og offentlige topplister beholdes.',
      )
    )
      return
    try {
      await request('delete', { id })
      if (currentProfile()?.id !== id) return
      leave()
      $('profileName').value = name()
      status('Profilen er slettet. Du spiller som gjest.')
    } catch {
      status('Kunne ikke slette profilen. Prøv igjen.')
    }
  }
  sync()
}
