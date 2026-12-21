import { bindPause } from './pause-menu.js'
import { setupFjell } from './fjell.js'
import { freerideCoach } from './fri-coach.js'
import { language, decimal, translatePage, t as tr } from './i18n.js'
import './drop.css'
import { setupProfile } from './profile.js'
import { modeHelp } from './mode-help.js'
import { cmToEdge, timingPhase, timingResult } from './timing.js'
import { cycleCamera, cameraLabels } from './ski-camera.js'
import { storage, sessionOnly } from './storage.js'
import { replayShot, cameras } from './replay-camera.js'
import { venue } from './jump-hills.js'
import { jumpUI, landingGuide, technique } from './jump-ui.js'
import './jump-ui.css'
import { jumpReplay } from './jump-replay.js'
import { openRun, saveRun, transfer } from './ranking.js'
import { hopPad } from './hop-pad.js'
import { jumpScore, formatPoints } from './jump-score.js'
import { showJump, updateTally, showFall, boardLine } from './results.js'
import { nickname } from './nickname.js'
import { highlights } from './cuts.js'
import { playFilm } from './film.js'
import { createArchivedDescent } from './archived-descent.js'
import { createDescent, TOUR_VERSION, LIMIT, remaining } from './wild.js'
import { dailySeed, mountainName, validSeed, createMountain, startFree, stepFree } from './freeride.js'
import { winterMenus } from './menu-snow.js'
import { finishZoom, skateTime, slideAt, runoutTime } from './finish.js'
import { graphics, resolveWeatherName } from './graphics.js'
import { snapshotRun } from './debug-api.js'
import { giCapturePlan } from './gi/index.js'
import { photoMode } from './photo.js'
import { setupRideMusic } from './music.js'
import { createShowcase } from './showcase.js'
import { makeScene } from './scene.js'
import { recordSnowFrame } from './edge-spray.js'
import { warmupStates } from './effect-warmup.js'
import { dropFrame } from './drop.js'
import { createJump, stepJump, EDGE, HILL, jumpWind, jumpField } from './jump.js'
import { models } from './models.js'
import { playableWardrobe } from './wardrobe-play.js'
import { collision } from './fall.js'
import { renderPose } from './core/fixed-step.js'
import { createShell } from './core/shell.js'
import {
  createRun as race,
  step as ski,
  DT,
  clamp,
  controls,
  LENGTH as raceLength,
  METRE,
  SECOND,
  KPH,
} from './physics.js'
import { modePicker } from './mode-picker.js'
import {
  recordFinishedRun,
  readPinnedNext,
  markDoneForToday,
  isDoneForToday,
  downloadReminder,
  modeHref,
  modeLabel,
  todayChallenge,
  weekRunCount,
} from './habit.js'
import { currentProfile } from './rewards.js'
import { createInput, rumble } from './input/index.js'
import { showTargets, decoratePicker } from './progress-ui.js'
import * as sound from './audio.js'
const menuSnow = winterMenus()
const touch = matchMedia('(pointer: coarse)')
const pad = hopPad()
const $ = (id) => document.getElementById(id)
const all = (q) => [...document.querySelectorAll(q)]
const params = new URLSearchParams(location.search)
const route = location.pathname.split('/')[1]
const home = !route || route === 'index.html'
const jump = route === 'hopp' || (home && params.has('hopp'))
const free = route === 'tur' || route === 'fri' || (home && !jump && params.has('fri'))
const endless = free && route !== 'fri' && !(params.has('review') && params.has('legacy'))
const rawSeed = Number(
  route === 'tur' || route === 'fri' ? location.pathname.split('/')[2] : params.get('fri'),
)
const seed = validSeed(rawSeed) ? rawSeed : dailySeed()
const archive = endless && params.has('review') && params.has('archive')
const version = !endless ? 1 : archive ? Number(params.get('archive')) : TOUR_VERSION
const mountain = endless
  ? version === 1
    ? createArchivedDescent(seed)
    : createDescent(seed, version)
  : free
    ? createMountain(seed)
    : undefined
const LENGTH = mountain?.LENGTH ?? raceLength
const sport = endless ? 'tur' : free ? 'fri' : jump ? 'jump' : 'race'
function boardFor(sport, seed) {
  const seeded = sport === 'tur' || sport === 'fri'
  const competition = seeded ? '?sport=' + sport + '&seed=' + seed : sport === 'jump' ? '?sport=jump' : ''
  return {
    sport,
    competition,
    rankingQuery: sport === 'jump' ? competition + '&scoring=points' : competition,
    fallQuery: (competition || '?sport=race') + '&scoring=fall',
    course: seeded ? tr('Frikjøring · ') + mountainName(seed) + ' · ' + seed
      : sport === 'jump' ? tr('Hoppbakke · Hagehoppet') : tr('Fjellside · Granskaret'),
  }
}
const currentBoard = boardFor(sport, seed)
const { competition, rankingQuery, fallQuery } = currentBoard
const legacyDuel = jump && /^\/hopp\/\d+$/.test(location.pathname)
const createRun = free ? (x) => startFree(x, mountain) : jump ? createJump : race,
  step = free ? (r, d) => stepFree(r, d, mountain) : jump ? stepJump : ski
const bestKey = endless
  ? 'frikjoring-v' + version + '-' + seed
  : free
    ? 'fjell-v1-' + seed
    : jump
      ? venue.practice
        ? 'jump-local-v1-' + venue.hill.id + '-best'
        : 'mini-best-points-v1'
      : 'granskaret-v2-best'
let trigger = false,
  quiet = 0,
  lastHit = 0
let scene
const modes = all('#sports > a[data-sport]')
const courseLinks = [$('parkLink'), $('pondLink'), $('krasjLink')]
if (__RUSH_ENABLED__) {
  const link = $('rushLink')
  link.href = '/fjordrush.html'
  $('pickerRush').hidden = false
  link.removeAttribute('aria-disabled')
  link.querySelector('.coming').remove()
}
modes.find((link) => link.dataset.sport === (free ? 'tur' : sport)).setAttribute('aria-current', 'page')
if (free || jump) $('modeHelp').innerHTML = modeHelp(jump, free && !endless)
if (free) {
  document.body.classList.add('freeride')
  setupRideMusic($('rideMusic'), $('rideVolume'), $('ridePercent'))
  document.querySelector('.meta').innerHTML = '<b>' + mountain.name + '</b> <i></i> ' + tr('67,2 m')
  $('route').hidden = false
  $('rid').textContent = (seed === dailySeed() ? tr('Dagens fjell') : tr('Fjell')) + ' · ' + seed
  $('reroll').href = '/?fri=' + (100000 + ((seed - 100000 + 1 + Math.floor(Math.random() * 899999)) % 900000))
  $('best').textContent = '– p'
  document.querySelector('.record use').setAttribute('href', '#trophy')
  document.querySelector('.record .cap').textContent = tr('Lokal rekord')
  $('share').lastChild.textContent = tr('Del tur')
  $('card').alt = tr('Delingskort med poengene dine')
}
if (endless) {
  document.querySelector('.meta').innerHTML = '<b>' + mountain.name + '</b> <i></i> 10 min'
}
$('hopKey').hidden = jump
$('pop').hidden = jump
if (jump) {
  document.querySelector('.meta').innerHTML = '<b>Hagehoppet</b> <i></i> 3 m'
  $('slider').step = 1
  $('minus').ariaLabel = tr('Lavere startbom')
  $('plus').ariaLabel = tr('Høyere startbom')
  $('turnL').textContent = tr('↓ Løft')
  $('turnR').textContent = tr('↑ Senk')
  $('turnL').ariaLabel = tr('Løft skituppen')
  $('turnR').ariaLabel = tr('Senk skituppen')
  $('wind').hidden = false
  showWind(EDGE)
  $('best').textContent = '– p'
  $('share').lastChild.textContent = tr('Del hopp')
  $('resultTitle').style.textTransform = 'none'
  $('card').alt = tr('Delingskort med hoppoengene dine')
  document.querySelector('.stats').innerHTML =
    '<div>Toppfart<b id="top"></b></div><div>Sats<b id="jump"></b></div><div>Lengde<b id="distance"></b></div>'
}
if (!jump && (!free || endless)) {
  const help = document.createElement('li')
  help.innerHTML =
    '<b>Løssnøskred.</b> I bratt pudder kan et hardt skjær løsne snø under skien. Slipp styretasten og rett opp, eller sprett ut av snøen med mellomrom før du mister balansen.'
  document.querySelector('#info ol').append(help)
}
try {
  scene = await makeScene($('view'), jump, mountain)
  graphics(scene)
} catch (e) {
  $('loading').textContent = tr('Spillet trenger WebGL 2. Prøv å slå på maskinvareakselerasjon i nettleseren.')
  throw e
}
const metres = (cm) => (cm / 100).toFixed(2).replace('.', decimal) + ' m'
const clock = (ms, discipline = sport) =>
  discipline === 'tur' || discipline === 'fri'
    ? ms.toLocaleString(language) + ' p'
    : discipline === 'jump'
      ? formatPoints(ms, decimal) + ' p'
      : Math.floor(ms / 60000) +
        ':' +
        String(Math.floor(ms / 1000) % 60).padStart(2, '0') +
        decimal +
        String(ms % 1000).padStart(3, '0')
let resized = true,
  orbitTime = 0,
  lastOrbit = -Infinity
// Physics runs in whole 120 Hz steps; each frame draws an interpolated pose
// between the last two steps so frames that ran 1 or 2 (3 or 4) steps match.
const shell = createShell(
  {
    name: sport,
    load,
    background,
    pre: holdFrame,
    throttle,
    update,
    simulating: () => live,
    rate: () => rate,
    canStep: () => r.status === 'running',
    step: tick,
    late,
    render,
    resize() {
      resized = true
    },
    pause(why) {
      if (why === 'hidden' && (runningOut || mode === 'ready')) sound.ambience()
      if (why !== 'lost') clear()
      pause()
    },
    resume: () => startAudio(),
  },
  // Slow motion scales simulated time: 1 / SECOND clock units per second.
  { canvas: $('view'), dt: DT, units: 1 / SECOND, maxDelta: 0.12, pauseOnBlur: true, carry: false },
)
const stepper = shell.clock
const poseKeys = ['x', 'y', 's', 'yaw', 'pitch', 'roll', 'lean', 'trim', 'bank', 'sink', 'vx', 'v', 'vy', 'snowRoll']
const pose = renderPose(poseKeys)
let mode = 'ready',
  start = 0,
  r = createRun(),
  elapsed = 0,
  post = 0,
  paused = false,
  dir = 0,
  frames = [],
  inputs = [],
  replay = false,
  personal = false,
  authorization,
  runName,
  attempt = 0
let best = Number(storage.getItem(bestKey)) || 0
const bestUI = () => {
  if (best) $('best').textContent = clock(best)
}
bestUI()
const silentHandoff = location.hash === '#fortsett-stille' || location.hash === '#modus-stille'
function setSound() {
  const silent = !sound.enabled && (sessionOnly('sound') || silentHandoff)
  for (const link of courseLinks) link.href = link.pathname + (silent ? '#fortsett-stille' : '')
  $('audio').dataset.enabled = String(sound.enabled)
  for (const button of [$('audio'), $('modeSound')]) {
    button.querySelector('use').setAttribute('href', sound.enabled ? '#speaker' : '#silent')
    button.ariaLabel = sound.enabled ? tr('Slå av lyd') : tr('Slå på lyd')
  }
}
setSound()
// One activation on entry. A same-tab mode link replaces the document,
// so carry a single-use destination across the navigation.
const loading = $('loading')
const welcome = $('welcome')
const picker = $('modePicker')
const quietMotion = matchMedia('(prefers-reduced-motion: reduce)')
// With storage disabled, a one-use fragment stays in the browser and is
// removed immediately, so a reload or copied link still opens normally.
const pickerHandoff = location.hash === '#modus' || location.hash === '#modus-stille'
const handoff = location.hash === '#fortsett' || silentHandoff
if (handoff) {
  if (silentHandoff && sound.enabled) {
    sound.toggle(false)
    setSound()
  }
  history.replaceState(history.state, '', location.pathname + location.search)
}
let continued = handoff
try {
  continued ||= sessionStorage.getItem('next-mode') === location.href
  sessionStorage.removeItem('next-mode')
} catch {}
bindPause(free ? 'tur' : sport, () => !sound.enabled)
const gameMenu = $('gameMenu')
$('menuButton').onclick = $('pauseOptions').onclick = () => {
  clear()
  resized = true
  gameMenu.showModal()
  gameMenu.scrollTop = 0
}
gameMenu.onclose = () => { resized = true }
for (const link of [...modes, $('reroll')]) {
  link.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    if (link.hasAttribute('aria-current') && gameMenu.open) {
      event.preventDefault()
      gameMenu.close()
      return
    }
    try {
      if (!silentHandoff && !sessionOnly('sound')) {
        sessionStorage.setItem('next-mode', link.href)
        return
      }
    } catch {}
    event.preventDefault()
    const target = new URL(link.href)
    target.hash = sound.enabled ? 'fortsett' : 'fortsett-stille'
    location.assign(target)
  })
}
const reviewing = params.has('review')
const jumpPanel = jump && !reviewing ? jumpUI() : null
const fjell = sport === 'race' && !reviewing ? setupFjell({ place, mount: scene.mountGuide, resumePractice }) : null
const coach = endless && !reviewing ? freerideCoach(mountain, resumePractice, scene.mountGuide) : null
// No competitive side effects for a local event or a rewind.
const localRun = () => Boolean(fjell?.event || coach?.practising || venue.practice)
function resumePractice({ run, prefix }) {
  if (mode !== 'result') return
  authorization = null
  runName = ''
  drop(false)
  r = run
  frames = prefix
  stepper.acc = -1
  updateHud()
}
let pullback = 0
welcome.hidden = reviewing || continued
function startAudio(event) {
  if (welcome.hidden && mode === 'ready' && !document.hidden && !reviewing) sound.unlock(!!event?.isTrusted)
}
function showStart() {
  pullback = quietMotion.matches ? 0 : 0.62
  resized = true
}
function showWelcome() {
  sound.pauseMusic(true)
  sound.ambience()
  welcome.hidden = false
  welcome.focus({ preventScroll: true })
  resized = true
}
// Keep the same music phrase playing when moving between the picker and the hill.
function updateMenuMix() {
  sound.menuMix(picker.open || gameMenu.open)
}
picker.addEventListener('toggle', updateMenuMix)
gameMenu.addEventListener('toggle', updateMenuMix)
const chooseMode = modePicker(picker, modes, quietMotion, showStart, showWelcome)
function refreshHabitPin() {
  const pin = $('habitPin')
  const link = $('habitPinLink')
  const label = $('habitPinLabel')
  if (!pin) return
  const profile = currentProfile()
  const challenge = todayChallenge()
  const pinned = readPinnedNext()
  const rested = isDoneForToday()
  const dailyDone = profile?.last === challenge.day
  const highlight = !rested && profile && !dailyDone ? challenge.mode : ''
  const previewFor = {
    race: 'fjellside',
    jump: 'hoppbakke',
    tur: 'fri',
    park: 'triksparken',
    pond: 'vannsklie',
    krasj: 'krasj',
  }
  decoratePicker()
  all('.modes [data-preview]').forEach((btn) => {
    btn.classList.toggle('habitSuggest', !!highlight && btn.dataset.preview === previewFor[highlight])
  })
  modes.forEach((a) => a.classList.toggle('habitSuggest', !!highlight && a.dataset.sport === highlight))
  for (const link of courseLinks) link.classList.toggle('habitSuggest', link.id === highlight + 'Link')
  if (highlight) {
    pin.hidden = false
    link.hidden = false
    label.textContent = tr('Dagens utfordring')
    link.textContent = challenge.label
    link.href = challenge.href
    return
  }
  if (!rested && pinned) {
    pin.hidden = false
    link.hidden = false
    label.textContent = pinned.reason || tr('Neste runde')
    link.textContent = pinned.label || modeLabel(pinned.mode)
    link.href = pinned.href || modeHref(pinned.mode)
    return
  }
  const week = weekRunCount()
  if (week) {
    pin.hidden = false
    label.textContent = tr('Denne uka · ') + week + tr(' runder')
    link.hidden = true
    return
  }
  pin.hidden = true
  link.hidden = false
  label.textContent = ''
}
picker.addEventListener('toggle', () => {
  if (picker.open) refreshHabitPin()
})
addEventListener('profilechange', () => {
  if (picker.open) refreshHabitPin()
})
const atPickerHome = home && !jump && !free && !fjell?.event
const cycleLighting = storage.getItem('light') === 'sol' && !params.has('dag') && !params.has('vaer')
let showcase, showcaseStart
const openPickerOnLoad = atPickerHome && pickerHandoff && !reviewing
if (atPickerHome) {
  document.querySelector('.brand').onclick = (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    chooseMode(event)
  }
  if (openPickerOnLoad) {
    history.replaceState(history.state, '', location.pathname + location.search)
    welcome.hidden = true
  }
}
function enterGame(event) {
  if (!loading.hidden || welcome.hidden) return
  sound.pauseMusic(false)
  sound.unlock()
  welcome.hidden = true
  resized = true
  if (atPickerHome) chooseMode(event)
  else showStart()
}
welcome.onclick = enterGame
if (continued && !reviewing) sound.unlock()
for (const event of ['pointerdown', 'pointerup', 'keydown']) {
  addEventListener(event, startAudio, { capture: true, once: true })
}
$('modeSound').onclick = $('audio').onclick = () => {
  sound.toggle()
  setSound()
}
let selectedModel, workshop
const collection = $('collection')
function select({ model, color, outfit }) {
  selectedModel = model
  scene.setType(model, outfit)
  scene.setColor(color)
  $('modelIcon').src = '/models/' + model + '.png'
  $('choose').style.setProperty('--suit', color)
  $('choose').title = tr('Skistua · ') + (outfit ? tr('Min hopper') : tr(models[model][0]))
  resized = true
}
function refreshSkier() {
  if (mode === 'ready' && !replay) select(playableWardrobe())
}
addEventListener('wardrobechange', refreshSkier)
addEventListener('profilechange', refreshSkier)
addEventListener('pageshow', (event) => {
  if (event.persisted) refreshSkier()
})
$('pickerBuilder').onclick = $('menuBuilder').onclick = $('choose').onclick = async () => {
  clear()
  // The scene loop sleeps while the workshop is open. Fade its looping wind first.
  sound.ambience()
  collection.showModal()
  collection.scrollTop = 0
  if (workshop) return workshop.open()
  try {
    const { createWorkshop } = await import('./skistua.js')
    if (collection.open && !workshop) workshop = createWorkshop(collection, sound.workshopBus)
  } catch (error) {
    console.error(error)
    collection.querySelector('span').textContent = tr('Kunne ikke åpne Skistua. Lukk og prøv igjen.')
  }
}
refreshSkier()
function place(v) {
  if (mode !== 'ready') return
  start = Math.round(clamp(v, -9, 9) * 100) / 100
  if (jump) start = Math.round(start)
  $('slider').value = start
  $('slider').ariaValueText =
    start === 0
      ? tr('Midten')
      : (sport === 'race'
          ? (Math.abs(start) * METRE * 100).toFixed(2).replace('.', decimal)
          : Math.round(Math.abs(start) * METRE * 100)) +
        tr(' cm til ') + (start < 0 ? tr('venstre') : tr('høyre'))
  if (!jump)
    document.querySelector('.aim label').textContent =
      start === 0 ? tr('Velg startposisjon') : $('slider').ariaValueText
  if (jump) {
    document.querySelector('.aim label').textContent = $('slider').ariaValueText =
      tr('Startbom ') + (10 + start) + tr(' av 19')
    jumpPanel?.preview(10 + start)
  }
  r = createRun(start)
}
place(fjell?.start ?? 0)
$('slider').oninput = (e) => place(+e.target.value)
$('music').onclick = () => {
  sound.toggleMusic()
  updateOptions()
}
$('chase').hidden = jump
function updateOptions() {
  $('music').querySelector('span').textContent = tr('Musikk · ') + (sound.music ? tr('På') : tr('Av'))
  $('music').setAttribute('aria-pressed', String(sound.music))
  $('rideVolume').disabled = !sound.music
  $('chase').querySelector('span').textContent = tr('Kamera · ') + tr(cameraLabels[scene.settings.camera])
  $('voices').querySelector('span').textContent = tr('Rop ved fall · ') + (sound.voices ? tr('På') : tr('Av'))
  $('voices').setAttribute('aria-pressed', String(sound.voices))
  $('motion').querySelector('span').textContent = tr('Fartsuskarphet · ') + (scene.settings.blur ? tr('På') : tr('Av'))
  $('motion').setAttribute('aria-pressed', String(scene.settings.blur))
}
$('voices').onclick = () => {
  sound.toggleVoices()
  updateOptions()
}
$('chase').onclick = () => {
  scene.settings.camera = cycleCamera(scene.settings.camera)
  updateOptions()
}
$('motion').onclick = () => {
  scene.settings.blur = !scene.settings.blur
  storage.setItem('shutter', scene.settings.blur ? 'yes' : 'no')
  updateOptions()
}
updateOptions()
if (touch.matches) {
  const steps = document.querySelectorAll('#info li')
  steps[0].innerHTML = jump
    ? '<b>Velg startbom.</b> Dra i snøen eller bruk pilene. Høyere bom gir mer fart. Trykk på Slipp hopperen.'
    : '<b>Velg linje.</b> Dra sidelengs i snøen eller bruk pilene. Trykk på Slipp hopperen.'
  if (jump) {
    steps[1].innerHTML =
      '<b>Ta sats.</b> Trykk én gang på Sats eller i bakken like før kanten. Etterpå ser du hvor godt du traff.'
    steps[2].innerHTML =
      '<b>Fly i balanse.</b> Hold venstre side for å løfte tuppen og høyre for å senke den. Sikt mot 15° og slipp.'
  } else {
    const steerHelp =
      '<b>Styr med tomlene.</b> Hold på venstre eller høyre side. Dra over midten for å bytte retning. Slipp for å rette opp.'
    const popHelp =
      '<b>Hopp.</b> Trykk for å hoppe. Hold for å løfte skituppen i lufta. Dra opp for å senke den. Slipp når vinkelen er riktig.'
    if (free) steps[0].insertAdjacentHTML('afterend', '<li>' + steerHelp + '</li><li>' + popHelp + '</li>')
    else {
      steps[1].innerHTML = steerHelp
      steps[2].innerHTML = popHelp
      steps[3].remove()
    }
    if (!free || endless)
      steps[steps.length - 1].innerHTML =
        '<b>Løssnøskred.</b> Slipp svingen for å rette opp eller trykk på Hopp for å komme ut av snøen.'
  }
  if (!free)
    document.querySelector('#info ol+p').textContent =
      tr('Trykk på pause for flere valg. Den runde pilen tar deg tilbake til start.')
}
if (jump) {
  document
    .querySelector('#info ol')
    .insertAdjacentHTML(
      'beforeend',
      '<li><b>Vind.</b> Pilen viser hvor vinden blåser. Opp er medvind, ned er motvind. Motvind gir trekk og medvind gir tillegg. Vinden er lik for alle.</li><li><b>Stil.</b> Fem dommere vurderer sats, svev nær 15° og myk landing. Høyeste og laveste karakter strykes. De tre andre gir inntil 60 poeng.</li>',
    )
}
document
  .querySelector('#info ol')
  .insertAdjacentHTML(
    'beforeend',
    '<li><b>Beste fall.</b> Fjellside, Hoppbakke og Frikjøring deler én toppliste for fall. Du får poeng for støt, fallengde og rotasjon. Høyde og lengde i lufta etter krasjet gir bonus. Lander du på hodet først, får du 1,5 ganger fallpoengene.</li>',
  )
translatePage($('info'))
translatePage(document.querySelector('.stats'))
function showWind(s) {
  const { along, cross } = jumpWind(s)
  const direction = Math.abs(along) < 0.1 ? tr('Sidevind') : along < 0 ? tr('Motvind') : tr('Medvind')
  const label = direction + ' · ' + Math.hypot(along, cross).toFixed(1).replace('.', decimal) + ' m/s'
  const el = $('wind')
  if (el.querySelector('span').textContent !== label) el.querySelector('span').textContent = label
  el.querySelector('svg').style.transform = 'rotate(' + Math.atan2(cross, along).toFixed(2) + 'rad)'
}
function change(next) {
  sound.setLobby(next === 'ready' || next === 'result')
  pullback = 0
  $('wind').hidden = !jump || !['ready', 'run'].includes(next)
  if (jump && next === 'ready') {
    showWind(EDGE)
    jumpPanel?.ready()
  }
  $('steer').classList.remove('learnt')
  mode = next
  fjell?.change(next, replay)
  if (next !== 'coast') {
    $('hud').style.removeProperty('--zoom')
    $('hud').classList.remove('timed')
  }
  document.body.dataset.mode = mode
  $('hud').hidden = mode === 'ready' || mode === 'result' || mode === 'countdown'
  $('fallCombo').hidden = true
  $('liveBonus').hidden = true
  $('liveSpin').dataset.turn = ''
  $('steer').hidden = replay || mode !== 'run' || (jump && !r.took)
  $('takeoff').hidden = !jump || mode !== 'run' || replay || r.took
  $('replayCamera').hidden = !replay || mode !== 'run'
  $('exitReplay').textContent = tr('Avslutt reprise')
  $('exitReplay').hidden = !replay || mode === 'result'
  $('lapLabel').textContent = replay ? tr('Reprise') : jump ? tr('Til kanten') : free ? tr('Poeng') : tr('Tid')
}
let cuts = [],
  cancelFilm,
  movieFile
const cameraButton = $('replayCamera')
const cameraNames = Object.keys(cameras)
let cameraChoice = 'auto'
function setReplayCamera(choice) {
  cameraChoice = choice
  const label = cameras[choice]
  cameraButton.querySelector('span').textContent = label
  cameraButton.ariaLabel = tr('Bytt reprisekamera, nå ') + label
  cameraButton.title = tr('Bytt kamera (C)')
}
cameraButton.onclick = () =>
  setReplayCamera(cameraNames[(cameraNames.indexOf(cameraChoice) + 1) % cameraNames.length])
function currentShot() {
  if (!replay || mode !== 'run') return ''
  return replayShot(cameraChoice, r, frames, cuts, quietMotion.matches)
}
function clearMovie() {
  movieFile = null
  if ($('saveMovie').href) URL.revokeObjectURL($('saveMovie').href)
  $('saveMovie').removeAttribute('href')
  $('movieLinks').hidden = $('movieNote').hidden = true
  $('movie').disabled = false
}
function exitMovie() {
  cancelFilm?.()
  cancelFilm = null
  $('cinema').close()
  sound.setLobby(true)
  resized = true
  shell.retime()
}
$('skipMovie').onclick = exitMovie
$('cinema').oncancel = (e) => {
  e.preventDefault()
  exitMovie()
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden && cancelFilm) exitMovie()
})
$('movie').onclick = () => {
  if (!cuts.length || cancelFilm) return
  clearMovie()
  sound.setLobby(false)
  $('cinema').showModal()
  cancelFilm = playFilm({
    scene,
    frames,
    cuts,
    mountain,
    canvas: $('screen'),
    caption: jump ? venue.hill.name : free ? mountain.name : 'Granskaret',
    score: $('resultTitle').textContent,
    done(blob) {
      cancelFilm = null
      exitMovie()
      if (!blob) {
        $('movieNote').hidden = false
        $('movieNote').textContent = tr('Du kan se filmen her, men nettleseren støtter ikke lagring.')
        return
      }
      const filename =
        'Lommehopp-' +
        (free ? seed : jump ? venue.hill.name : 'Granskaret') +
        (blob.type.includes('mp4') ? '.mp4' : '.webm')
      movieFile = new File([blob], filename, { type: blob.type })
      $('saveMovie').href = URL.createObjectURL(blob)
      $('saveMovie').download = filename
      $('movieLinks').hidden = false
      $('sendMovie').hidden = !navigator.canShare?.({ files: [movieFile] })
      $('saveMovie').focus()
    },
  })
}
$('sendMovie').onclick = async () => {
  try {
    await navigator.share({ files: [movieFile], title: 'Lommehopp' })
  } catch (e) {
    if (e.name !== 'AbortError') $('saveMovie').focus()
  }
}
function reset() {
  coach?.reset()
  $('startCount').textContent = ''
  endReplay = null
  delete $('view').dataset.shot
  runningOut = false
  clearMovie()
  cuts = []
  sound.hush()
  attempt++
  all('dialog[open]').forEach((d) => d.close())
  paused = replay = false
  stepper.acc = post = 0
  pose.cut()
  inputs = []
  frames = []
  clear()
  document.activeElement?.blur()
  change('ready')
  refreshSkier()
  place(start)
  sound.ambience()
}
async function requestStart() {
  if (mode !== 'ready' || $('drop').disabled) return
  if (fjell?.event || venue.practice) {
    authorization = null
    runName = ''
    return drop(false, !jump)
  }
  if (!playerName) return askName(true)
  const id = attempt, name = playerName, position = start, model = selectedModel
  clear()
  $('drop').disabled = true
  const timer = setTimeout(() => { $('dropText').textContent = tr('Kobler til …') }, 250)
  let label = tr('Slipp hopperen')
  let offline = false
  try {
    const auth = await openRun(competition, name, position, model)
    if (id !== attempt || document.hidden || document.querySelector('dialog[open]') ||
        start !== position || model !== selectedModel || name !== playerName) return
    authorization = auth
    runName = name
  } catch (error) {
    if (error.status === 409) {
      askName(true)
      $('nick').setCustomValidity(error.message)
      $('nick').reportValidity()
      return
    }
    if (error.status === 429) {
      label = tr('Vent litt og prøv igjen')
      return
    }
    // Preview / no Blob DB returns 503. Match park/pond: still allow a local run.
    authorization = null
    runName = name
    offline = true
    label = tr('Spiller uten toppliste')
  } finally {
    clearTimeout(timer)
    $('dropText').textContent = label
    $('drop').disabled = false
  }
  if (offline) $('message').textContent = tr('Kunne ikke synkronisere. Du kan fortsatt spille lokalt.')
  drop(false, !jump)
}
let countdown = 0, duration = 0, played = false
function drop(again = false, staged = false) {
  runningOut = false
  endReplay = null
  delete $('view').dataset.shot
  podium = 0
  completeAt = 0
  sound.hush()
  document.activeElement?.blur()
  sound.setLobby(false, !again)
  sound.unlock()
  sound.leaveGate()
  clear()
  $('results').close()
  replay = again
  if (replay) setReplayCamera('auto')
  if (!replay) {
    attempt++
    frames = []
    inputs = []
    personal = false
    $('message').textContent = ''
    $('retryScore').hidden = true
    $('crashScore').hidden = true
    $('retryFall').hidden = true
    fallDetails = null
  }
  r = createRun(start)
  trigger = false
  quiet = lastHit = 0
  post = dir = 0
  stepper.acc = -0.21
  paused = false
  if (jump) {
    $('push').disabled = false
    $('pushLabel').textContent = tr('Sats · ett trykk')
  }
  if (staged) {
    duration = played || quietMotion.matches ? 2 : 2.65
    countdown = 0
    stepper.acc = 0
    change('countdown')
    return
  }
  change('run')
  if (free) sound.tone(425)
  else if (!replay) sound.raceStart(jump)
}
$('drop').onclick = requestStart
$('again').onclick = reset
$('habitDone').onclick = () => {
  markDoneForToday()
  $('habitNext').hidden = true
  $('habitDone').hidden = true
  $('habitRemind').hidden = true
  $('resultLabel').textContent = tr('Ferdig for i dag')
  refreshHabitPin()
}
$('retry').onclick = reset
$('replay').onclick = () => drop(true)
$('fallReplay').onclick = () => {
  drop(true)
  r = frames[Math.max(0, frames.length - 162)]
  stepper.acc = 0
}
function pop() {
  if (!jump && mode === 'run' && !paused && !replay) trigger = true
}
// One thumb owns the pad through takeoff. The other can still steer.
const hopButton = $('pop')
if (touch.matches)
  hopButton.setAttribute('aria-description', tr('Hold for å løfte skituppen. Dra opp for å senke den.'))
hopButton.onpointerdown = (e) => {
  if (!touch.matches) return pop()
  if (jump || mode !== 'run' || paused || replay) return
  if (pad.down(e.pointerId, e.clientY, r)) hopButton.setPointerCapture(e.pointerId)
}
hopButton.onpointermove = (e) => pad.move(e.pointerId, e.clientY)
hopButton.onlostpointercapture = release
hopButton.onclick = (e) => {
  if (e.detail) return
  if (touch.matches && r.air && mode === 'run' && !replay && !paused) {
    pad.down('activate', 0, r)
    pad.release('activate', false)
  } else pop()
}
function takeoff() {
  if (jump && !replay && mode === 'run' && !r.took && r.trigger === null) trigger = true
}
$('push').onpointerdown = takeoff
$('push').onclick = takeoff
$('exitReplay').onclick = () => {
  sound.hush()
  if (frames.at(-1)?.status === 'finished' && !endless) post = jump ? 1.46 : 3.8
  else if (frames.at(-1)?.status === 'crash') post = Math.max(post, 0.95)
  finish()
}
all('.back').forEach((b) => (b.onclick = reset))
const isBetter = (score, previous) => !previous || (free || jump ? score > previous : score < previous)
function finish() {
  const result = frames.at(-1)
  if (!result) return
  r = result
  const won = endless ? r.points > 0 : r.status === 'finished'
  sound.ambience()
  clear()
  const points = jump ? jumpScore(r) : null
  const score = free ? r.points : jump ? points?.total : r.ms
  const violent = !!collision(r, mountain)?.dynamic
  $('fallReplay').hidden = !violent
  $('results').classList.toggle('with-fall', violent)
  if (!replay && (!localRun() || venue.practice) && won && isBetter(score, best)) {
    best = score
    personal = true
    storage.setItem(bestKey, best)
    bestUI()
  }
  $('resultLabel').textContent = won
    ? personal
      ? tr('Ny lokal rekord')
      : jump
        ? tr('Stående landing')
        : tr('I mål')
    : jump
      ? tr('Fall · hoppet teller ikke')
      : free
        ? tr('Brutt · ') + clock(r.points) + tr(' før fallet')
        : tr('Brutt etter ') + clock(r.ms)
  $('resultTitle').textContent = won ? clock(score) : tr(r.reason)
  if (endless) {
    const label = r.status === 'crash' ? tr(r.reason) : r.manual ? tr('Tur avsluttet') : tr('Tiden er ute')
    $('resultLabel').textContent = (personal ? tr('Ny lokal rekord · ') : '') + label
    $('resultTitle').textContent = clock(score)
  }
  $('distance').textContent = metres(Math.round(Math.min(LENGTH, r.s) * METRE * 100))
  $('top').textContent = Math.round(r.top * KPH) + tr(' km/t')
  $('jump').textContent = metres(Math.round(r.longest * METRE * 100))
  if (jump) {
    $('distance').textContent = metres(r.cm)
    showJump(points, quietMotion.matches)
    $('technique').hidden = false
    $('technique').classList.add('jumpAdvice')
    $('technique').textContent = technique(r)
    if (!replay) jumpPanel?.finish(r, points, inputs, personal)
    $('jump').textContent = r.trigger === null ? tr('Ingen') : Math.round(r.quality * 100) + ' %'
  }
  $('share').hidden = !won || localRun()
  const habitNext = $('habitNext')
  const habitDone = $('habitDone')
  const habitRemind = $('habitRemind')
  // Keep habit CTAs after a reprise — only refresh them on a real finish.
  if (!replay && !localRun() && (won || endless)) {
    const habit = recordFinishedRun(sport, {
      score,
      best: personal,
      won,
    })
    showTargets(habit.targets)
    if (habitNext && habit.next) {
      habitNext.hidden = false
      $('habitNextReason').textContent = habit.next.reason
      const nextLink = $('habitNextLink')
      nextLink.textContent = habit.next.label
      nextLink.href = habit.next.href
    }
    if (habitDone) habitDone.hidden = false
    if (habitRemind) {
      habitRemind.hidden = false
      habitRemind.onclick = () => downloadReminder(habit.next?.mode || sport)
    }
  } else if (!replay && habitNext) {
    habitNext.hidden = true
    if (habitDone) habitDone.hidden = true
    if (habitRemind) habitRemind.hidden = true
  }
  if (violent) {
    $('crashScore').hidden = false
    $('fallRank').hidden = localRun()
    if (!endless) $('resultLabel').textContent = tr(r.reason)
    if (!fallDetails && scene.fall?.settled) fallDetails = scene.fall.score()
    showFall(fallDetails, endless)
  }
  $('duelResult').hidden = !won || !targetMs || localRun()
  if (won && targetMs) {
    if (free || (jump && !legacyDuel))
      $('duelResult').textContent =
        score === targetMs
          ? tr('Uavgjort!')
          : score > targetMs
            ? tr('Du vant med ') + clock(score - targetMs) + '!'
            : tr('Du manglet ') + clock(targetMs - score) + '.'
    else if (jump) {
      $('duelResult').textContent =
        r.cm === targetMs
          ? tr('Dødt løp!')
          : r.cm > targetMs
            ? tr('Du hoppet ') + metres(r.cm - targetMs) + tr(' lenger!')
            : tr('Du manglet ') + metres(targetMs - r.cm) + '.'
    } else {
      const seconds = (Math.abs(targetMs - r.ms) / 1000).toFixed(3).replace('.', decimal)
      $('duelResult').textContent =
        r.ms === targetMs
          ? tr('Dødt løp!')
          : r.ms < targetMs
            ? tr('Du slo tiden med ') + seconds + ' s!'
            : tr('Du var ') + seconds + tr(' s bak.')
    }
  }
  if (won && !replay && runName && authorization && mode !== 'coast') sendScore()
  if (!replay) cuts = highlights(frames, mountain).map(cut => ({ ...cut, title: tr(cut.title) }))
  orbitTime = 0
  completeAt = 0
  if (!replay && (!points || quietMotion.matches)) completeScore()
  runningOut = jump && won
  change('result')
  resized = true
  $('results').classList.toggle('record-run', personal && !replay)
  $('results').classList.toggle('has-points', !!points)
  if (!replay) $('results').setAttribute('data-burst', '')
  if (!replay) fjell?.finish({ start, frames, inputs, personal })
  coach?.result(frames, personal, replay, start)
  $('results').showModal()
  $('results').scrollTop = 0
  $('again').focus({ preventScroll: true })
}
let pauseOrbit = 0
const photo = photoMode($('view'), () => { resized = true }, drawPaused)
function drawPaused() {
  const launch = mode === 'countdown' ? dropFrame(countdown, duration, quietMotion.matches, true) : null
  const state = scene.frame(r, 'paused', elapsed)
  state.post = post
  state.replay = replay
  state.frames = frames
  state.orbit = pauseOrbit
  state.photo = photo()
  state.launch = launch
  scene.draw(state)
}
$('graphics').addEventListener('graphicschange', () => {
  resized = true
})
function pause() {
  if (!['countdown', 'run', 'coast'].includes(mode) || paused) return
  paused = true
  pauseOrbit = 0
  resized = true
  sound.pauseMusic(true)
  sound.hush()
  clear()
  sound.ambience()
  $('bank').hidden = !endless || replay || mode !== 'run' || !r.tick
  $('pauseMenu').showModal()
}
$('bank').onclick = () => {
  if (!endless || replay || mode !== 'run' || !r.tick) return
  r.status = 'finished'
  r.manual = true
  frames[r.tick - 1] = { ...frames.at(-1), status: 'finished', manual: true }
  $('graphics').close()
  gameMenu.close()
  $('pauseMenu').close()
  finish()
}
$('stop').onclick = pause
$('pauseMenu').onclose = () => {
  $('bank').hidden = true
  sound.pauseMusic(false)
  paused = false
  shell.retime()
}
$('guide').onclick = () => {
  $('info').showModal()
  clear()
}
all('.dismiss, .x:not(.back)').forEach((b) => (b.onclick = () => b.closest('dialog').close()))
$('results').oncancel = (e) => {
  e.preventDefault()
  reset()
}
let boardMode = 'normal',
  fallDetails = null
function setBoard(type, period = 'day') {
  boardMode = type
  for (const el of all('[data-board]')) el.setAttribute('aria-pressed', String(el.dataset.board === type))
  document.querySelector('#board small').textContent =
    type === 'fall'
      ? tr('Beste fall per navn · Norsk tid')
      : type === 'legacy'
        ? tr('Tidligere hopp mangler stil- og vinddata.')
        : type === 'distance'
          ? tr('Lengste landede hopp per navn · Norsk tid')
          : sport === 'race' ? tr('Beste tid per navn · Norsk tid') : tr('Beste poengsum per navn · Norsk tid')
  loadBoard(period)
}
for (const el of all('[data-board]'))
  el.onclick = () =>
    setBoard(
      el.dataset.board,
      el.dataset.board === 'legacy'
        ? 'all'
        : document.querySelector('[data-tab][aria-pressed=true]').dataset.tab,
    )
transfer(() => $('save').requestSubmit())
let playerName = nickname(storage.getItem('nick'))
let startAfterName = false
function showPlayer() {
  $('editPlayer').textContent = playerName ? playerName + tr(' · Endre navn') : tr('Velg navn')
}
showPlayer()
setupProfile(value => { playerName = value; showPlayer() })
function askName(startNow) {
  clear()
  startAfterName = startNow
  const field = $('nick')
  field.value = playerName
  field.setCustomValidity('')
  $('submit').textContent = startNow ? tr('Start runden') : tr('Bruk navnet')
  $('player').showModal()
  if (!touch.matches) {
    field.focus()
    field.select()
  }
}
$('editPlayer').onclick = () => askName(false)
$('nick').oninput = () => $('nick').setCustomValidity('')
$('save').onsubmit = (e) => {
  e.preventDefault()
  const name = nickname($('nick').value)
  if (!name) {
    $('nick').setCustomValidity(
      tr('Bruk 1–16 tegn med minst én bokstav eller ett tall. Mellomrom, punktum, bindestrek og understrek er tillatt.'),
    )
    $('nick').reportValidity()
    return
  }
  playerName = name
  storage.setItem('nick', name)
  dispatchEvent(new Event('playernamechange'))
  showPlayer()
  $('nick').blur()
  $('player').close()
  if (startAfterName) requestStart()
  else if ($('board').open) loadBoard(document.querySelector('[data-tab][aria-pressed=true]').dataset.tab)
}
function fitKeyboard() {
  const view = window.visualViewport
  if (!view || !touch.matches) return
  $('player').style.setProperty('--keys-top', view.offsetTop + 'px')
  $('player').style.setProperty('--keys-height', view.height + 'px')
}
$('player').addEventListener('toggle', fitKeyboard)
window.visualViewport?.addEventListener('resize', fitKeyboard)
window.visualViewport?.addEventListener('scroll', fitKeyboard)
const mountainScope = $('mountainScope')
let request = 0, selectedPeriod
mountainScope.onchange = () => loadBoard(selectedPeriod)
async function loadBoard(period) {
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
        : combined ? tr('Frikjøring') : currentBoard.course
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
      $('boardCourse').textContent = tr('Frikjøring · ') + players + (players === 1 ? tr(' spiller') : tr(' spillere'))
    $('listCount').textContent = Number.isInteger(playersToday) ? tr('På denne listen i dag: ') + playersToday : ''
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
    const nick = playerName.toLowerCase()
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
all('[data-tab]').forEach((b) => (b.onclick = () => loadBoard(b.dataset.tab)))
function openBoard() {
  clear()
  selectedPeriod = undefined
  document.querySelector('[data-board=normal]').textContent =
    sport === 'jump' ? tr('Hoppoeng') : sport === 'race' ? tr('Fjellside') : tr('Frikjøring')
  document.querySelector('[data-board=legacy]').hidden = sport !== 'jump'
  document.querySelector('[data-board=distance]').hidden = sport !== 'tur'
  $('board').showModal()
  showToday()
  $('board').scrollTop = 0
  setBoard(mode === 'result' && !$('crashScore').hidden ? 'fall' : 'normal')
}
$('leaders').onclick = $('ranking').onclick = openBoard
$('fallRank').onclick = () => $('ranking').click()
function refreshBoard() {
  showToday()
  loadBoard(document.querySelector('[data-tab][aria-pressed=true]').dataset.tab)
}
async function showToday() {
  const stats = $('todayStats')
  try {
    const res = await fetch('/api/scores?stats=today', { cache: 'no-store' })
    if (!res.ok) throw Error()
    const { rounds, players, partial } = await res.json()
    const modes = ['race', 'jump', 'tur', 'park', 'pond', 'krasj']
    const total = modes.reduce((sum, mode) => sum + (rounds[mode] ?? 0), 0)
    $('todaySummary').textContent = tr('Hele spillet i dag · ') + players + (players === 1 ? tr(' spiller') : tr(' spillere')) + ' · ' + total + (total === 1 ? tr(' runde') : tr(' runder'))
    for (const mode of modes) $(mode + 'Count').textContent = rounds[mode] ?? 0
    $('statsNote').textContent = tr('Alle grener · Norsk tid') + (partial ? tr(' · Delvis historikk fra før oppdateringen') : '')
    stats.hidden = false
  } catch { stats.hidden = true }
}

function saveResult(query, message, retry) {
  const id = attempt
  $(retry).hidden = true
  const body = JSON.stringify({
    name: runName,
    start,
    inputs,
    model: selectedModel,
    ticks: endless ? frames.length : undefined,
  })
  return saveRun(authorization, query, body, (resume) => {
    if (id !== attempt) return
    $(message).textContent = tr('Venter på nett · prøver igjen automatisk')
    $(retry).hidden = false
    $(retry).onclick = () => {
      $(retry).hidden = true
      $(message).textContent = tr('Lagrer …')
      resume()
    }
  }).finally(() => {
    if (id === attempt) $(retry).hidden = true
  })
}
async function registerFall() {
  const id = attempt
  $('fallRank').textContent = tr('Beregner fallpoeng …')
  try {
    const data = await saveResult(fallQuery, 'fallRank', 'retryFall')
    if (id !== attempt) return
    if (!data.details) throw Error(tr('Kunne ikke lagre fallet.'))
    if (data.podium && !replay) podium = data.podium
    fallDetails = data.details
    if ($('results').open) showFall(fallDetails, endless)
    $('fallRank').textContent = data.pending
      ? tr('Fallet venter på kontroll')
      : tr('Lagret · Beste fall · Nr. ') + data.rank + tr(' gjennom tidene →')
    if ($('board').open) refreshBoard()
  } catch (error) {
    if (id !== attempt) return
    $('fallRank').textContent = error.constructor === Error ? error.message : tr('Ikke lagret · Beste fall →')
  }
}
async function sendScore() {
  const id = attempt
  const unchanged = tr('Lagret · Dagens beste for ') + runName + tr(' står fortsatt.')
  $('message').textContent = tr('Kontrollerer resultatet …')
  try {
    const data = await saveResult(rankingQuery, 'message', 'retryScore')
    if (id === attempt && data.podium && !replay)
      podium = podium ? Math.min(podium, data.podium) : data.podium
    if (data.pending) {
      if (id === attempt) $('message').textContent = tr('Resultatet venter på kontroll.')
      return
    }
    if ($('board').open) refreshBoard()
    if (id === attempt)
      $('message').textContent =
        data.improved === false
          ? data.jumpImproved
            ? tr('Nytt lengste hopp i dag · Lagret')
            : unchanged
          : tr('Lagret · ') + data.name + tr(' · Nr. ') + data.rank + tr(' gjennom tidene')
  } catch (error) {
    if (id !== attempt) return
    $('message').textContent =
      error.constructor === Error ? error.message : tr('Resultatet ble ikke lagret. Sjekk nettet og prøv igjen.')
  }
}

// Pads send the same key codes as the keyboard. Descents also take the
// stick as quarter-step lean levels; ski jumping keeps integer inputs.
const stick = createInput({
  keys: { extra: 'KeyC' },
  analogue: () => !jump && welcome.hidden,
  legend: jump ? ['steer', 'jump', 'pause', 'restart'] : ['steer', 'tilt', 'jump', 'pause', 'restart'],
  labels: jump ? { jump: 'Sats' } : { tilt: 'Løft / senk' },
})
const pressed = new Map()
// Preserve a short tap even if it starts and ends between animation frames.
const taps = new Map()
let drag = null
function steer() {
  const vals = [...pressed.values(), ...taps.values()]
  return Number(vals.includes(1)) - Number(vals.includes(-1)) || stick.steer()
}
function pitchInput() {
  const thumb = pad.pitch(r)
  if (thumb) return thumb
  const vals = [...pressed.values(), ...taps.values()]
  return Number(vals.includes(4)) - Number(vals.includes(-4))
}
function clear() {
  pad.clear()
  pressed.clear()
  drag = null
  taps.clear()
}
function press(key, d) {
  if (mode === 'ready') place(start + d * (jump ? 1 : 0.4))
  if (mode === 'run' && typeof key === 'number' && !replay) taps.set(key, d)
  pressed.set(key, d)
}
const menuKeys = { KeyG: 'visual', KeyT: 'leaders', KeyH: 'guide' }
addEventListener('keydown', (e) => {
  if (!loading.hidden || e.isComposing || e.defaultPrevented || e.altKey || e.metaKey || e.ctrlKey) return
  const code = e.code
  if (!welcome.hidden) {
    if (code === 'Space' || code === 'Enter' || code === 'NumpadEnter') {
      e.preventDefault()
      if (!e.repeat) enterGame()
    }
    return
  }
  const dialog = document.activeElement?.closest('dialog[open]') || document.querySelector('dialog[open]')
  const editing =
    e.target instanceof HTMLElement &&
    (e.target.matches('input:not([type=range]), textarea, select') || e.target.isContentEditable)
  if (fjell && mode === 'ready' && e.shiftKey && !editing && !dialog &&
    (code === 'ArrowLeft' || code === 'ArrowRight')) {
    e.preventDefault()
    place(start + (code === 'ArrowLeft' ? -0.01 : 0.01))
    return
  }
  if (editing || e.shiftKey) return
  if ($('cinema').open) {
    if (code === 'Space' || code === 'Escape') {
      e.preventDefault()
      if (!e.repeat) exitMovie()
    }
    return
  }
  if (dialog) {
    if (code === 'KeyB' && !e.repeat && (dialog === $('results') || dialog === $('graphics'))) {
      e.preventDefault()
      $('music').click()
      return
    }
    if (code === 'Escape') {
      if (e.repeat) e.preventDefault()
      return
    } // Native dialog cancellation closes only the top layer.
    if (code === 'Space' && e.target instanceof HTMLButtonElement && e.target !== $('again')) {
      if (e.repeat) e.preventDefault()
      return
    }
    const commands =
      dialog === $('results')
        ? {
            Space: 'again',
            KeyP: 'replay',
            KeyK: 'movie',
            KeyF: 'fallReplay',
            KeyT: 'ranking',
            KeyD: 'share',
            KeyR: 'reset',
          }
        : dialog === $('graphics')
          ? { KeyM: 'motion', KeyC: 'chase' }
          : dialog === $('pauseMenu')
            ? { KeyR: 'reset', KeyF: 'photoMode', KeyG: 'pauseVisual', KeyM: 'motion', KeyB: 'music', KeyC: 'chase' }
            : dialog === gameMenu
              ? menuKeys
              : {}
    const id = commands[code]
    if (id) {
      e.preventDefault()
      if (!e.repeat) {
        if (id === 'reset') reset()
        else if (!$(id).hidden && !$(id).disabled) $(id).click()
        else if (code === 'KeyT') $('leaders').click()
      }
    }
    return
  }
  if (code === 'Space' && e.repeat) {
    e.preventDefault()
    return
  }
  if (mode === 'ready' && !e.repeat && Object.hasOwn(menuKeys, code)) {
    e.preventDefault()
    $(menuKeys[code]).click()
    return
  }
  if (
    code === 'Space' &&
    e.target instanceof HTMLButtonElement &&
    e.target.matches(':focus-visible') &&
    e.target !== cameraButton &&
    e.target !== $('drop')
  ) {
    if (e.repeat) e.preventDefault()
    return
  }
  if (code === 'KeyC' && !e.repeat) {
    if (!cameraButton.hidden) cameraButton.click()
    else if (!jump && !replay) $('chase').click()
  }
  if (!e.repeat && code === 'KeyB') $('music').click()
  if (!e.repeat && code === 'KeyM') $('motion').click()
  if (['ArrowUp', 'ArrowDown', 'KeyW', 'KeyS'].includes(code)) {
    e.preventDefault()
    if (!e.repeat && mode === 'run') pressed.set(code, code === 'ArrowUp' || code === 'KeyW' ? -4 : 4)
  } else if (['ArrowLeft', 'ArrowRight', 'KeyA', 'KeyD'].includes(code)) {
    e.preventDefault()
    if (!e.repeat) press(code, code === 'ArrowLeft' || code === 'KeyA' ? -1 : 1)
  } else if (code === 'Space' || code === 'Escape' || code === 'KeyR') {
    e.preventDefault()
    if (e.repeat) return
    if ((code === 'Escape' || code === 'Space') && !$('exitReplay').hidden) $('exitReplay').click()
    else if (code === 'KeyR') reset()
    else if (mode === 'ready' && code === 'Escape') $('menuButton').click()
    else if (mode === 'ready' && code === 'Space') requestStart()
    else if (code === 'Space') {
      if (jump) takeoff()
      else pop()
    } else pause()
  }
})
addEventListener('keyup', (e) => pressed.delete(e.code))
// Blur, a hidden tab and device loss pause through the shell (pause hook).
for (const [key, d] of [
  ['minus', -1],
  ['plus', 1],
  ['turnL', -1],
  ['turnR', 1],
  ['lower', -4],
  ['raise', 4],
]) {
  const b = $(key)
  b.onpointerdown = (e) => {
    b.setPointerCapture(e.pointerId)
    press(e.pointerId, d)
  }
  b.onclick = (e) => {
    if (e.detail) return
    if (mode === 'ready') place(start + d * (jump ? 1 : 0.5))
    else if (mode === 'run' && !paused && !replay) taps.set(key, d)
  }
  b.onlostpointercapture = release
}
$('view').onpointerdown = (e) => {
  if (paused || replay || (mode === 'ready' && drag)) return
  if (mode === 'ready') drag = { id: e.pointerId, x: e.clientX, start, span: jump ? 22 : scene.openingSpan() }
  else if (mode === 'run' && jump && !r.took) takeoff()
  else if (mode === 'run') press(e.pointerId, e.clientX < innerWidth / 2 ? -1 : 1)
  e.target.setPointerCapture(e.pointerId)
}
$('view').onpointermove = (e) => {
  if (drag?.id === e.pointerId) place(drag.start + ((e.clientX - drag.x) * drag.span) / innerWidth)
  else if (mode === 'run' && pressed.has(e.pointerId) && Math.abs(e.clientX - innerWidth / 2) > 10)
    press(e.pointerId, e.clientX < innerWidth / 2 ? -1 : 1)
}
$('view').onlostpointercapture = release
function release(e) {
  pad.release(e.pointerId, e.type !== 'pointerup')
  if (e.type === 'pointercancel' || (e.type === 'lostpointercapture' && pressed.has(e.pointerId)))
    taps.delete(e.pointerId)
  if (drag?.id === e.pointerId) drag = null
  pressed.delete(e.pointerId)
}
addEventListener('pointerup', release)
addEventListener('pointercancel', release)
screen.orientation?.addEventListener('change', clear)

// Always read the pose just drawn. Server confirmation may arrive while
// slow motion is still playing and must never give away the final score.
function liveCrash(fall) {
  const { total, speed, cm, degrees, headFirst, airCm, heightCm, airBonus } = fall.score()
  $('fallCombo').hidden = false
  $('cue').hidden = true
  $('liveFall').textContent = total + tr(' fallpoeng')
  $('liveBonus').hidden = !headFirst
  $('liveImpact').textContent = tr('Støt ') + (speed / 10).toFixed(1).replace('.', decimal) + tr(' km/t')
  $('liveSlide').textContent = metres(cm)
  $('liveAir').hidden = !airBonus
  if (airBonus)
    $('liveAir').textContent = tr('Høyde ') + heightCm + tr(' cm · I lufta ') + airCm + ' cm · +' + airBonus + ' p'
  const spin = $('liveSpin')
  const turn = String(Math.floor(degrees / 180))
  if (spin.dataset.turn !== turn) {
    spin.dataset.turn = turn
    const mark = document.createElement('b')
    spin.replaceChildren(mark)
  }
  spin.firstChild.textContent = degrees + '°'
  $('pace').textContent = Math.round(fall.speed * KPH)
}
function updateHud() {
  $('clock').textContent = clock(free ? r.points : r.ms)
  $('pace').textContent = Math.round(Math.hypot(r.vx, r.v, r.vy) * KPH)
  const progress = jump
    ? clamp(r.took ? r.flight / (110 * HILL) : r.s / EDGE)
    : endless
      ? 1 - r.tick / LIMIT
      : clamp(r.s / LENGTH)
  $('fraction').style.transform = 'scaleX(' + progress + ')'
  if (endless) {
    const left = remaining(r.tick)
    $('lapLabel').textContent =
      (replay ? tr('Reprise') : tr('Poeng')) +
      ' · ' +
      Math.floor(left / 60) +
      ':' +
      String(left % 60).padStart(2, '0')
  }
  const inFlight = !jump && r.air > 0.025 && r.s > 1
  if (!jump) {
    hopButton.hidden = !touch.matches && inFlight
    const pitch = pad.pitch(r)
    const state = pitch > 0 ? 'lift' : pitch < 0 ? 'lower' : inFlight ? 'air' : 'ground'
    if (hopButton.dataset.state !== state) hopButton.dataset.state = state
  }
  $('steer').classList.toggle('learnt', !jump && !inFlight && r.tick > 490)
  $('tilt').hidden = touch.matches || !inFlight
  document.querySelector('#steer .cap').hidden = !jump
  $('lower').classList.toggle('held', pitchInput() < 0)
  $('raise').classList.toggle('held', pitchInput() > 0)
  $('cue').classList.remove('ok')
  if (!jump && !endless) {
    $('hud').style.setProperty('--zoom', finishZoom(r.s - LENGTH + raceLength))
    if (r.s >= LENGTH - 11) $('lapLabel').textContent = replay ? tr('Reprise · ⅛×') : tr('Saktefilm · ⅛×')
  }
  let cue = r.air > 0.38 && r.s > 3 ? tr('Hopp · ') + metres(Math.round(r.flight * METRE * 100)) : ''
  if (jump) {
    showWind(r.s)
    $('lapLabel').textContent = (replay ? tr('Reprise · ') : '') + (r.took ? tr('Lengde') : tr('Til kanten'))
    $('clock').textContent = r.took
      ? metres(r.cm || Math.round(r.flight * METRE * 100))
      : Math.round(cmToEdge(r.s)) + ' cm'
    $('takeoff').hidden = r.took || replay
    $('steer').hidden = !r.took || replay || mode !== 'run'
    const cm = cmToEdge(r.trigger ?? r.s)
    const locked = r.trigger !== null
    if (!r.took && !replay) {
      if ($('push').disabled !== locked) {
        $('push').disabled = locked
        $('pushLabel').textContent = locked ? tr('Sats registrert') : tr('Sats · ett trykk')
      }
    }
    const trim = Math.round(((0.14 - 0.32 * r.angle) * 180) / Math.PI)
    const guide = landingGuide(r)
    document.querySelector('#steer .cap').textContent = guide?.label ?? tr('Vinkel ') + trim + '° / 15°'
    const feedback = r.took && r.airSteps < 30
    if (feedback || (!r.took && locked)) cue = timingResult(r.trigger)
    else if (!r.took) cue = ''
    else if (guide) cue = guide.cue
    else if (r.air < 3 * HILL && r.flight > 10 * HILL) cue = tr('Landing · ⅒×')
    else if (trim > 21) cue = tr('For høyt')
    else if (trim < 5) cue = tr('Løft tuppen')
    else cue = trim >= 14 && trim <= 16 ? tr('Godt løft') : tr('← Løft · Senk →')
    $('cue').classList.toggle(
      'ok',
      r.took && !feedback ? guide?.good ?? (trim >= 14 && trim <= 16) : locked && timingPhase(cm) === 'hit',
    )
  }
  if (free && !cue && !r.chain && r.s < 25) cue = tr('Sving og land mykt for poeng')
  if (free && r.chain && r.tick - r.lastMove <= 325 && !cue) {
    cue =
      tr(r.trick) +
      ' +' +
      r.award +
      (r.chain > 1 ? ' · ×' + (1 + (r.chain - 1) * 0.25).toLocaleString(language) : '')
    $('cue').classList.add('ok')
  }
  if (mode === 'run' && r.snowLoad > 0.38 && !r.air) {
    $('cue').classList.remove('ok')
    cue = Math.abs(r.lean) > 0.45 ? tr('Løssnø · Rett opp') : tr('Løssnøskred')
  }
  $('cue').hidden = !cue
  $('cue').textContent = cue
  const side = jump ? -pitchInput() || steer() : steer()
  $('turnL').classList.toggle('held', side < 0)
  $('turnR').classList.toggle('held', side > 0)
  if (!replay) fjell?.update(r, frames, controls(side, pitchInput(), false))
  coach?.hud(r, replay)
}
function advance() {
  if (replay) {
    r = frames[r.tick]
    return r
  }
  const input = fjell?.releaseOnly ? 0 : jump
    ? trigger
      ? 2
      : r.took
        ? -pitchInput() || steer()
        : 0
    : controls(steer(), pitchInput(), pad.takeImpulse() || trigger)
  trigger = false
  if (input !== dir) {
    inputs.push([r.tick, input])
    dir = input
  }
  taps.clear()
  step(r, dir)
  if (dir >= 11) {
    if (!r.air) pad.clear()
    dir -= 16
  }
  if (dir === 2) dir = 0
  const frame = recordSnowFrame(r, frames.at(-1), elapsed)
  frames.push(frame)
  return frame
}
function coast() {
  // Persist before the crash camera or finish animation can be skipped or closed.
  if (!replay && runName && authorization && (endless ? r.points > 0 : r.status === 'finished')) sendScore()
  change('coast')
  if (!jump && r.status === 'finished') {
    $('lapLabel').textContent = replay ? tr('Reprise · Mål') : free ? tr('I dalen · +100') : tr('Sluttid')
    $('hud').classList.add('timed')
    $('cue').hidden = true
  }
  if (collision(r, mountain)?.dynamic) {
    $('lapLabel').textContent = replay ? tr('Reprise') : r.swept ? tr('Løssnøskred') : tr('Krasjkamera')
    if (replay) return
    if (runName && authorization) registerFall()
    $('exitReplay').hidden = false
    $('exitReplay').textContent = tr('Hopp over')
  }
}
let runningOut = false,
  endReplay = null,
  podium = 0,
  completeAt = 0
function completeScore() {
  sound.reward('score')
  completeAt = elapsed + 0.66
}
let repeatWait = 0,
  lastIdle = -Infinity
// --- Frame loop on the shared mode shell (src/core/shell.js) -----------------
// Physics runs in whole 120 Hz steps at the slow-motion rate of the moment;
// each frame draws the pose interpolated between the last two steps.
let starting = false,
  launch,
  slow = false,
  rate = 0.5,
  live = false,
  broadcast
// Menus drawn outside the game: the picker's preview clips and menu snow.
function background(now) {
  if (collection.open) return false
  // The preview clips replace the live scene while the picker is open.
  if (picker.open && !document.hidden) {
    sound.gateWind(jump, free, start, true)
    if ($('board').open) menuSnow(now)
    if (!resized) return false
  } else if (!document.hidden && !photo()) menuSnow(now)
}
// The pause screen orbits at most 30 Hz; the game menu frames the toy once.
function holdFrame(dt, now) {
  if (cancelFilm) return true
  if (paused) {
    const still = quietMotion.matches || photo()
    if (!still) pauseOrbit += dt
    if (!resized && (still || now - lastIdle < 32)) return true
    resized = false
    lastIdle = now
    drawPaused()
    return true
  }
  // Frame the selected toy alongside the menu. Only re-render the portrait
  // on open, resize or a lighting change, leaving the start gate untouched.
  if (mode === 'ready' && gameMenu.open) {
    sound.gateWind(jump, free, start, true)
    if (!resized) return true
    resized = false
    if (innerWidth >= 900 && innerHeight > 540) {
      const state = scene.frame(r, 'paused', elapsed)
      state.launch = jump ? null : dropFrame(0, 2.65, quietMotion.matches, true)
      scene.draw(state)
    } else {
      scene.draw(scene.frame(r, 'ready', elapsed))
    }
    return true
  }
  elapsed += dt
}
// Leave the physics loop at full cadence. Limit GPU work only while idle on
// touch devices (time of skipped frames is dropped: shell option carry).
function throttle() {
  if (!touch.matches || resized || (mode !== 'ready' && mode !== 'result')) return 0
  if (document.querySelector('dialog[open]:not(#results):not(#graphics)') && !runningOut) return Infinity
  return mode === 'ready' && !pressed.size && !drag ? 32 : 0
}
function update(dt) {
  if (mode !== 'result' && (!touch.matches || mode === 'run')) scene.adapt(dt)
  launch = undefined
  broadcast = undefined
  starting = mode === 'countdown'
  const count = $('startCount')
  if (starting) {
    countdown += dt
    launch = dropFrame(countdown, duration, quietMotion.matches, true)
    if (tr(launch.label) !== count.textContent) {
      const number = document.createElement('span')
      number.textContent = tr(launch.label)
      count.replaceChildren(number)
      count.dataset.go = String(launch.left <= 0)
      if (launch.left > 0) sound.countBeep()
    }
    if (!launch.reduced && launch.t >= -0.60 && launch.t - dt < -0.60) sound.tone(640)
    if (launch.left <= 0) {
      played = true
      launch = null
      change('run')
      sound.raceStart()
      updateHud()
    }
  } else if (count.textContent && (mode !== 'run' || (countdown += dt) >= duration + 0.56)) {
    count.textContent = ''
  }
  if (mode === 'ready') {
    if (welcome.hidden && !picker.open) sound.gateWind(jump, free, start)
    pullback = Math.max(0, pullback - dt)
    const d = steer()
    if (jump) {
      repeatWait = d ? repeatWait + dt : 0
      if (repeatWait > 0.29) {
        place(start + d)
        repeatWait = 0.19
      }
    } else if (d) place(start + d * dt * 6.5)
    $('minus').classList.toggle('held', d < 0)
    $('plus').classList.toggle('held', d > 0)
  }
  live = mode === 'run' && !starting
  if (live) {
    const macroCut = currentShot() === 'macro'
    slow = macroCut || (jump ? r.took && r.flight > 10 * HILL && r.air < 3 * HILL : r.s >= LENGTH - 11)
    // Score in actual SI time. Keep the inrun rate through takeoff. Only slow the landing.
    rate = macroCut ? 0.075 : jump ? (slow ? 0.1 : 0.24) : slow ? 0.125 : 0.5
    if (!jump && !replay) $('lapLabel').textContent = free ? tr('Poeng') : tr('Tid')
  }
}
function tick() {
  const onTable = jump && !r.took
  pose.before(r)
  const frame = advance()
  if (r.rockTap?.tick === r.tick) sound.rockGlide(r.rockTap.force, r.lean)
  if (onTable && r.took) sound.releaseSki(r)
  for (const e of r.brushes) if (e.tick === r.tick) sound.branch(e)
  // Detect touchdown in the 120 Hz loop. Several steps can be batched
  // into one animation frame and the last jump step ends the run.
  if (frame.snowContact === 'landing') {
    pad.clear()
    for (const [id, d] of pressed) if (typeof id === 'number' && Math.abs(d) === 4) pressed.delete(id)
    if (r.status !== 'crash') {
      sound.land(r, slow)
      if (!replay && !quietMotion.matches) rumble(r.shock > 0.55 ? 16 : 8, r.shock > 0.55 ? 0.8 : 0.4)
    }
  }
}
function late(dt, now) {
  if (live) {
    sound.ambience(r, slow, mountain)
    updateHud()
    if (r.status !== 'running') {
      if (r.status === 'finished' && !endless) {
        if (!replay && !jump) {
          sound.tone(523, 0.45)
          sound.reward('line')
        }
      } else if (r.status === 'crash') sound.hit(r, collision(r, mountain))
      if (endless && r.status === 'finished') {
        finish()
        return false
      }
      coast()
      sound.stopMotion()
    }
  } else if (mode === 'coast') {
    post += dt
    const stopped =
      r.status === 'finished'
        ? jump
          ? slideAt(frames.at(-1), runoutTime(post), jumpField)
          : slideAt(frames.at(-1), skateTime(post), mountain)
        : null
    sound.coast(stopped || r, scene.fall, post)
    if (stopped) $('pace').textContent = Math.round(Math.hypot(stopped.v, stopped.vx, stopped.vy) * KPH)
    if (scene.fall) {
      if (scene.impact > 1.25 && post > lastHit + 0.19) {
        sound.thump(scene.impact, scene.fall, scene.impactPoint)
        lastHit = post
      }
      if (scene.fall.settled) quiet += dt
      if (quiet > 0.55) finish()
    } else if (stopped ? (jump ? post > 0.72 : stopped.stoppedFor > 0.49 || post > 4.25) : post > 0.88)
      finish()
  }
  if (mode === 'result') {
    if (jump && updateTally(now, quietMotion.matches) && !replay) completeScore()
    if (!replay && podium && completeAt && elapsed >= completeAt) {
      sound.reward(podium)
      podium = 0
      completeAt = 0
    }
    const gliding = runningOut
    if (gliding) {
      post += dt
      const glide = slideAt(frames.at(-1), runoutTime(post), jumpField)
      if (glide.stoppedFor > 0.36) {
        runningOut = false
        sound.ambience()
        if (!replay && !quietMotion.matches) endReplay = jumpReplay(frames)
      } else sound.coast(glide, null, post)
    } else if (endReplay && !quietMotion.matches) {
      broadcast = endReplay(dt)
      if (broadcast?.release) sound.releaseSki(broadcast.frame)
      if (!broadcast) {
        endReplay = null
        delete $('view').dataset.shot
      } else if ($('view').dataset.shot !== broadcast.shot) $('view').dataset.shot = broadcast.shot
    } else if (!quietMotion.matches) orbitTime += dt
    if (!resized && !gliding && !broadcast && (quietMotion.matches || now - lastOrbit < 32)) return false
    lastOrbit = now
  }
  resized = false
}
function render(alpha) {
  const shot = broadcast?.shot ?? currentShot()
  // Practice also holds the clock briefly, but the ski is already on the hill.
  const lift = mode === 'run' && !r.tick && !coach?.practising && stepper.acc < 0
  let demo
  if (atPickerHome && !welcome.hidden && mode === 'ready' && !quietMotion.matches) {
    if (!showcase) {
      showcase = createShowcase()
      showcaseStart = elapsed
    }
    demo = showcase(elapsed - showcaseStart)
    if (!cycleLighting) demo.sky = null
    welcome.style.setProperty('--fade', demo.fade)
  } else if (showcase) {
    showcase = null
    welcome.style.removeProperty('--fade')
  }
  if (demo) {
    scene.drawShowcase(demo, elapsed)
  } else {
    const state = scene.frame(
      broadcast
        ? broadcast.frame
        : lift
          ? { ...r, y: r.y - 0.48 * (stepper.acc / 0.21) ** 2 }
          : mode === 'run' && r.status === 'running'
            ? pose.sample(r, alpha)
            : r,
      mode,
      elapsed,
    )
    state.post = broadcast ? broadcast.post : post
    state.replay = replay || !!broadcast
    state.frames = frames
    state.shot = shot
    state.orbit = mode === 'result' ? orbitTime : 0
    state.intro = welcome.hidden && !picker.open ? pullback / 0.62 : 1
    state.launch = launch
    const snowMix = scene.draw(state)
    if (mode === 'coast' && scene.fall) liveCrash(scene.fall)
    sound.avalanche(snowMix, mode === 'coast' || shot === 'macro')
  }
  if (!loading.hidden) {
    loading.hidden = true
    document.body.classList.remove('booting')
    if (openPickerOnLoad) chooseMode()
  }
}
const alpineScenes = jump
  ? ['ready', 'active-play', 'air', 'finish', 'fall']
  : ['ready', 'trace', 'air', 'active-play', 'finish', 'fall', 'crash']
// On /?fri=123456 these distances frame the crest, impact and settling powder.
const freerideScenes = { crest: 50, airborne: 65, touchdown: 75.4, recovery: 83, clear: 99 }
if (endless) alpineScenes.push(...Object.keys(freerideScenes))
function drawRun() {
  const state = scene.frame(r, mode, elapsed)
  state.post = post
  state.replay = replay
  state.frames = frames
  return scene.draw(state)
}
function setNamedScene(name) {
  reset()
  place(free && name === 'fall' ? -6 : name === 'fall' ? 5 : name === 'crash' ? 9 : 0)
  if (name !== 'ready') {
    const goal = jump
      ? { 'active-play': 19, air: 40, finish: 51, fall: 80 }[name]
      : {
          ...freerideScenes,
          fall: 420,
          'active-play': 154,
          trace: 33,
          air: 93,
          finish: endless ? 190 : LENGTH - 4,
          crash: 420,
        }[name]
    if (!goal) throw Error(name)
    runName = ''
    drop()
    while (r.s < goal && r.status === 'running') {
      if (jump && name === 'fall' && r.took) pressed.set('test', 1)
      advance()
    }
    if (name === 'fall') {
      coast()
      post = 1.85
      drawRun()
    }
    if (name === 'crash' && r.status === 'crash') {
      post = 0.8
      finish()
    } else updateHud()
  }
  drawRun()
  return { state: name }
}
shell.mode.debug = {
  ready: () => Boolean(scene?.renderer) && $('loading').hidden,
  state: () => ({
    ...snapshotRun(r),
    playMode: mode,
    paused,
    replay,
    shot: currentShot(),
    follow: scene.settings.camera,
    weather: resolveWeatherName(params, storage.getItem('light')),
    tier: $('view').dataset.graphicsTier,
    settled: scene.fall?.settled,
    fallSpeed: scene.fall?.speed,
  }),
  camera: () => ({
    follow: scene.settings.camera,
    shot: currentShot() || '',
    available: false,
  }),
  scenes: alpineScenes,
  bookmarks: jump ? giCapturePlan() : [],
  setScene: setNamedScene,
  motionBlur: () => scene.settings.blur,
  setMotionBlur: (on) => {
    scene.settings.blur = on
    storage.setItem('shutter', on ? 'yes' : 'no')
    $('motion').querySelector('span').textContent = tr('Fartsuskarphet · ') + (on ? tr('På') : tr('Av'))
    $('motion').setAttribute('aria-pressed', String(on))
  },
}
if (import.meta.env.DEV) {
  window.__THREE_GAME_DIAGNOSTICS__ = {
    get renderer() {
      return { ...scene.renderer.info.render, ...scene.renderer.info.memory }
    },
    get state() {
      return {
        ...r,
        mode,
        paused,
        replay,
        shot: currentShot(),
        settled: scene.fall?.settled,
        fallSpeed: scene.fall?.speed,
      }
    },
  }
  window.__THREE_GAME_TEST_HOOKS__ = {
    setPausedForScreenshot(b) {
      shell.setHeld(b)
    },
    setState: setNamedScene,
  }
}
// Build effect pipelines behind the loading label (?prewarm=0 skips, for A/B).
async function load() {
  shell.host = scene
  try {
    await scene.ready
    if (params.get('prewarm') !== '0')
      await scene.prewarm(warmupStates({ createRun, step, record: recordSnowFrame, start, jump }))
  } catch (error) {
    console.warn('[lommehopp] prewarm skipped', error)
  }
}
shell.boot()

// Moderators view the same 120 Hz reconstruction with the normal replay camera.
// Never submit, claim a name or overwrite a local best while reviewing a run.
async function review() {
  const kind = params.get('board')
  const response = await fetch('/api/admin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'replay', kind, id: params.get('review') }),
  })
  const record = await response.json()
  if (!response.ok) throw Error(record.error)
  if (
    mode !== 'ready' ||
    record.version !== version ||
    record.sport !== (endless ? 'tur' : free ? 'fri' : jump ? 'jump' : 'race') ||
    (free && record.seed !== seed)
  )
    throw Error(tr('Reprisen passer ikke til denne bakken.'))
  place(record.start)
  select({ model: record.model, color: models[record.model][2] })
  inputs = record.inputs
  const run = createRun(start)
  let cursor = 0,
    control = 0
  frames = []
  for (let tick = 0; tick < record.ticks; tick++) {
    if (run.status !== 'running') throw Error(tr('Spillversjonen er endret.'))
    if (inputs[cursor]?.[0] === tick) control = inputs[cursor++][1]
    step(run, control)
    if (control >= 11) control -= 16
    if (control === 2) control = 0
    frames.push(recordSnowFrame(run, frames.at(-1), tick * DT * SECOND * 2))
  }
  if (endless && run.status === 'running') Object.assign(frames.at(-1), { status: 'finished', manual: true })
  if (frames.at(-1).status === 'running') throw Error(tr('Spillversjonen er endret.'))
  $('message').textContent = tr('Kontroll av ') + record.name
  if (kind === 'fall') fallDetails = record.details
  drop(true)
}
if (params.has('review')) review().catch((error) => alert(error.message))

const targetMs = Number(document.body.dataset.target)
if (venue.practice) document.title = venue.hill.name + (venue.cup ? ' · Cup' : '') + ' | Lommehopp'
else if (language === 'en' && (free || jump || targetMs)) {
  const course = free ? tr('Frikjøring · ') + mountain.name : currentBoard.course
  document.title = (targetMs ? tr('Slå ') + (legacyDuel ? metres(targetMs) : clock(targetMs)) + ' · ' : '') +
    course + ' | Lommehopp'
}
if (targetMs) {
  $('target').textContent = tr('Slå ') + (legacyDuel ? metres(targetMs) : clock(targetMs))
  $('target').hidden = false
}
let challenge
$('share').onclick = async () => {
  const menu = $('shareMenu'),
    note = $('shareNote'),
    card = $('card')
  const token = attempt
  card.hidden = $('shareActions').hidden = $('linkBox').hidden = true
  $('copyLink').textContent = tr('Kopier lenke')
  note.textContent = tr('Kontrollerer resultatet og lager kortet …')
  menu.showModal()
  try {
    const response = await fetch('/api/challenge' + rankingQuery, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ start, inputs, ticks: endless ? frames.length : undefined }),
    })
    const data = await response.json()
    if (token !== attempt) return
    if (!response.ok) {
      note.textContent = tr(data.error)
      return
    }
    const locale = language === 'en' ? '?lang=en' : ''
    challenge = {
      url: location.origin + data.path + locale,
      title: 'Lommehopp',
      text: free
        ? tr('Jeg fikk ') + clock(data.ms) + tr(' på ') + mountain.name + tr('. Slår du meg i frikjøring?')
        : jump
          ? tr('Jeg fikk ') + clock(data.ms) + tr(' i Hagehoppet. Slår du meg?')
          : tr('Jeg kjørte Granskaret på ') + clock(data.ms) + tr('. Slår du tiden min?'),
    }
    card.src = data.path + '.png' + locale
    await card.decode()
    if (token !== attempt) return
    card.hidden = $('shareActions').hidden = false
    $('nativeShare').hidden = !navigator.share
    $('linkBox').value = challenge.url
    $('download').href = card.src
    $('download').download = 'Lommehopp-' + data.ms + '.png'
    note.textContent = /^(localhost|127[.]|0[.]0[.]0[.]0)/.test(location.hostname)
      ? tr('Lenken virker bare på denne maskinen. Du kan dele bildet nå.')
      : tr('Lenken åpner bakken med resultatet ditt som mål. Navnet følger ikke med.')
  } catch {
    note.textContent = tr('Klarte ikke å lage kortet. Lukk og prøv igjen.')
  }
}
$('copyLink').onclick = async () => {
  try {
    await navigator.clipboard.writeText(challenge.url)
    $('copyLink').textContent = tr('Lenke kopiert')
  } catch {
    $('linkBox').hidden = false
    $('linkBox').select()
  }
}
$('nativeShare').onclick = async () => {
  try {
    await navigator.share(challenge)
  } catch (err) {
    if (err.name !== 'AbortError') $('shareNote').textContent = tr('Kopier lenken for å dele.')
  }
}
