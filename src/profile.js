import { language, decimal, t as tr } from './i18n.js'
import './email-verify.css'
import { confirmEmail, signIn } from './email-verify.js'
import './profile.css'
import { profileRequest as request, initialWardrobe } from './profile-api.js'
import { storage, sessionOnly } from './storage.js'
import { player } from './ranking.js'
import { currentProfile, cacheProfile, forgetProfile } from './rewards.js'
import { disciplines, dailyGoal, colorsFor, disciplineFor, disciplineCount } from './goals.js'
import { nickname } from './nickname.js'
import { readWardrobe, saveWardrobe, palette } from './wardrobe.js'

const $ = (id) => document.getElementById(id)
const status = (text) => {
  $('profileStatus').textContent = text
}
const playerKey = 'lh-player-v1'
const dirty = 'lh-outfit-dirty'
const recordNames = { ...disciplines, tur4: disciplines.tur, tur5: disciplines.tur, krasj2: disciplines.krasj }
const oslo = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Oslo' })
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

function render() {
  const profile = currentProfile()
  const label = profile?.name || tr('Logg inn')
  for (const button of [$('openProfile'), $('pickerProfile')]) {
    button.querySelector('span').textContent = button.title = label
  }
  $('profileTitle').textContent = profile?.name || tr('Opprett profil')
  $('guestPanel').hidden = !!profile
  $('accountPanel').hidden = !profile
  if (!profile) return
  const day = oslo.format(new Date())
  const mode = dailyGoal(day)
  const done = profile.last === day
  $('profileDay').textContent = done ? tr('✓ Dagens utfordring fullført') : tr('Dagens utfordring')
  $('profileGoal').textContent =
    (done ? tr('Resultat godkjent i ') : tr('Få et godkjent resultat i ')) + tr(disciplines[mode])
  const preview = {
    race: 'fjellside',
    jump: 'hoppbakke',
    tur: 'fri',
    park: 'triksparken',
    pond: 'vannsklie',
    krasj: 'krasj',
  }[mode]
  $('profileHero').style.setProperty('--photo', 'url(/modus/' + preview + '.webp)')
  $('verifyProfile').hidden = !!profile.emailVerified
  const records = $('profileRecords')
  records.replaceChildren()
  for (const [course, name] of Object.entries(recordNames)) {
    const value = profile.best[course]
    if (!value) continue
    const sport = disciplineFor(course)
    const row = document.createElement('div')
    const score = document.createElement('b')
    score.textContent =
      sport === 'race'
        ? (value / 1000).toFixed(3).replace('.', decimal) + ' s'
        : (sport === 'jump' ? value / 10 : value).toLocaleString(language) + ' p'
    const icon = document.querySelector(
      ['park', 'pond', 'krasj'].includes(sport) ? '#' + sport + 'Link svg' : '[data-sport="' + sport + '"] svg',
    )
    const label = course === 'tur4' ? tr(name) + ' · v4' : course === 'krasj' || course === 'tur' ? tr(name) + ' · Original' : tr(name)
    row.append(icon.cloneNode(true), label, score)
    records.append(row)
  }
  if (!records.childElementCount) records.textContent = tr('Her vises det beste resultatet ditt i hver gren.')
  const colors = $('profileColors')
  colors.replaceChildren()
  const unlocked = colorsFor(profile)
  $('colorCount').textContent = unlocked.length + tr(' av 3 låst opp')
  const count = disciplineCount(profile)
  for (const [id, label, goal] of [
    [8, tr('Nordlys'), tr('Få ditt første resultat')],
    [9, tr('Midnatt'), Math.min(3, count) + tr(' av 3 grener')],
    [10, tr('Gull'), Math.min(3, profile.days) + tr(' av 3 dagsmål')],
  ]) {
    const row = document.createElement('div')
    const swatch = document.createElement('i')
    swatch.style.background = palette[id]
    const text = document.createElement('span')
    text.textContent = unlocked.includes(id) ? tr('✓ Låst opp') : goal
    row.append(swatch, label, text)
    colors.append(row)
  }
}

export function setupProfile(showName) {
  const dialog = $('profileDialog')
  const settings = $('profileSettings')
  const backup = $('profileBackup')
  function hideBackup() {
    $('backupText').value = ''
    $('backupText').hidden = true
    if (!settings.contains(backup)) $('logoutProfile').before(backup)
    settings.open = false
  }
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
      status(tr('Frakoblet. Endringene beholdes lokalt.'))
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
      if (remote.id !== active.id) throw Object.assign(Error(tr('Profilen er erstattet.')), { status: 404 })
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
        status(tr('En runde ble lagret på topplisten, men kunne ikke synkroniseres med profilen.'))
        storage.setItem('lh-sync-error', '')
      }
    } catch (err) {
      if (currentProfile()?.id !== active.id) return
      if (err.status === 404) {
        leave()
        render()
        status(tr('Profilen ble ikke funnet. Du fortsetter som gjest.'))
      } else if (err.status === 409 && saving) {
        const remote = await request('read').catch(() => null)
        if (
          remote?.id === active.id &&
          remote.version !== active.version &&
          currentProfile()?.id === active.id
        ) {
          if (same(readWardrobe(), remote.wardrobe) && name() === remote.name) return apply(remote)
          conflict = remote
          status(tr('To enheter har endret utstyret eller navnet. Velg hvilken versjon du vil beholde.'))
          $('useCloud').hidden = $('useLocal').hidden = false
        } else {
          status(err.message)
          $('syncAgain').hidden = false
        }
      } else {
        status(err.status ? err.message : tr('Kunne ikke synkronisere. Du kan fortsette lokalt.'))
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
  window.addEventListener('pageshow', (event) => {
    if (!event.persisted) return
    render()
    showName(name())
    sync()
  })
  window.addEventListener('wardrobechange', changed)
  window.addEventListener('profilechange', render)
  window.addEventListener('storage', (event) => {
    if (event.key === 'lh-profile-v1' || event.key === null) render()
  })
  window.addEventListener('playernamechange', changed)
  render()
  async function openProfile() {
    const active = currentProfile()
    if (!active) {
      resetStatus()
      const result = await signIn()
      if (!result) return
      if (result === 'register') $('profileName').value = name()
      else apply(result)
    }
    render()
    if (!dialog.open) dialog.showModal()
    dialog.scrollTop = 0
    if (active) sync()
    else if (!currentProfile()) $('profileName').focus()
    else dialog.querySelector('.x').focus()
  }
  $('pickerProfile').onclick = $('openProfile').onclick = $('alreadyRegistered').onclick = openProfile
  $('stayGuest').onclick = () => dialog.close()
  dialog.addEventListener('close', () => {
    for (const el of dialog.querySelectorAll('details')) el.open = false
    hideBackup()
    if (!conflict && $('syncAgain').hidden) status('')
  })
  let revision = 0
  dialog.addEventListener('close', () => revision++)
  $('registerForm').onsubmit = async (event) => {
    event.preventDefault()
    const run = ++revision
    const given = nickname($('profileName').value)
    if (!given) return status(tr('Skriv inn et spillernavn på 1–16 tegn.'))
    $('registerProfile').disabled = true
    try {
      const profile = await confirmEmail('register', { name: given, wardrobe: initialWardrobe() })
      if (run !== revision || !profile) return
      apply(profile)
      status(
        sessionOnly(playerKey)
          ? tr('Kun lagret i fanen. Kopier spillerkoden før du lukker den.')
          : tr('Profilen er klar.'),
      )
      settings.before(backup)
      $('backupProfile').focus()
    } finally {
      $('registerProfile').disabled = false
    }
  }
  $('verifyProfile').onclick = async () => {
    const active = currentProfile()
    const linked = await confirmEmail('verify', { id: active.id })
    if (!linked || currentProfile()?.id !== active.id) return
    cacheProfile({ ...currentProfile(), emailVerified: true })
    status(tr('E-posten er bekreftet. Du er klar for Fjordrush!'))
  }
  settings.ontoggle = () => {
    if (!settings.open) {
      $('backupText').value = ''
      $('backupText').hidden = true
    }
  }
  $('backupProfile').onclick = async () => {
    try {
      await navigator.clipboard.writeText(player())
      hideBackup()
      settings.querySelector('summary').focus()
      status(tr('Koden er kopiert. Oppbevar den privat.'))
    } catch {
      const output = $('backupText')
      output.hidden = false
      output.value = player()
      output.select()
      status(tr('Kopier den markerte koden manuelt.'))
    }
  }
  function leave() {
    hideBackup()
    clearTimeout(timer)
    forgetProfile()
    storage.setItem(dirty, '')
    storage.setItem('lh-sync-error', '')
    resetStatus()
    render()
  }
  $('logoutProfile').onclick = () => {
    if (storage.getItem(dirty)) return status(tr('Synkroniser utstyret før du logger ut.'))
    if (
      !confirm(
        currentProfile()?.emailVerified
          ? tr('Logge ut på denne enheten? Du kan logge inn igjen med e-post eller spillerkode.')
          : tr('Har du tatt vare på spillerkoden? Du trenger den for å logge inn igjen.'),
      )
    )
      return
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
        tr(
          'Slette profilen med utstyr og progresjon permanent? Lokale hoppere og offentlige topplister beholdes.',
        ),
      )
    )
      return
    try {
      if (currentProfile().emailVerified) {
        if ((await confirmEmail('delete', { id })) !== null) return
      } else await request('delete', { id })
      if (currentProfile()?.id !== id) return
      leave()
      $('profileName').value = name()
      status(tr('Profilen er slettet. Du spiller som gjest.'))
    } catch {
      status(tr('Kunne ikke slette profilen. Prøv igjen.'))
    }
  }
  sync()
}
