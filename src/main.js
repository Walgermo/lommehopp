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
import { session } from './game/session.js'
import { $, all } from './game/dom.js'
import { params, home, jump, free, endless, seed, version, mountain, LENGTH, sport, currentBoard, competition, rankingQuery, fallQuery, legacyDuel, createRun, step, bestKey, metres, clock, isBetter } from './game/discipline.js'
import { bindShare } from './game/share.js'
import { bindReview } from './game/review.js'
import { game, provide } from './game/context.js'
import { bindDebug } from './game/debug.js'
import { completeScore, shell, stepper, pose, createLoop } from './game/loop.js'
import { liveCrash, updateHud } from './game/hud.js'
import { pressed, taps, steer, pitchInput, clear, release, bindControls } from './game/controls.js'
import { askName, registerFall, sendScore, bindBoard } from './game/board.js'
// Bindings of this module used by src/game/ modules (read lazily).
provide(game, {
  select: () => select,
  place: () => place,
  drop: () => drop,
  scene: () => scene,
  shell: () => shell,
  currentShot: () => currentShot,
  reset: () => reset,
  finish: () => finish,
  pressed: () => pressed,
  updateHud: () => updateHud,
  advance: () => advance,
  coast: () => coast,
  menuSnow: () => menuSnow,
  touch: () => touch,
  pad: () => pad,
  loading: () => loading,
  welcome: () => welcome,
  picker: () => picker,
  quietMotion: () => quietMotion,
  gameMenu: () => gameMenu,
  coach: () => coach,
  startAudio: () => startAudio,
  chooseMode: () => chooseMode,
  atPickerHome: () => atPickerHome,
  cycleLighting: () => cycleLighting,
  openPickerOnLoad: () => openPickerOnLoad,
  collection: () => collection,
  change: () => change,
  photo: () => photo,
  drawPaused: () => drawPaused,
  pause: () => pause,
  steer: () => steer,
  clear: () => clear,
  liveCrash: () => liveCrash,
  load: () => load,
  fjell: () => fjell,
  showWind: () => showWind,
  hopButton: () => hopButton,
  pitchInput: () => pitchInput,
  enterGame: () => enterGame,
  cameraButton: () => cameraButton,
  exitMovie: () => exitMovie,
  requestStart: () => requestStart,
  pop: () => pop,
  takeoff: () => takeoff,
})
const menuSnow = winterMenus()
const touch = matchMedia('(pointer: coarse)')
const pad = hopPad()
session.trigger = false
session.quiet = 0
session.lastHit = 0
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
session.resized = true
session.orbitTime = 0
session.lastOrbit = -Infinity
session.mode = 'ready'
session.start = 0
session.r = createRun()
session.elapsed = 0
session.post = 0
session.paused = false
session.dir = 0
session.frames = []
session.inputs = []
session.replay = false
session.personal = false
session.attempt = 0
session.best = Number(storage.getItem(bestKey)) || 0
const bestUI = () => {
  if (session.best) $('best').textContent = clock(session.best)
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
  session.resized = true
  gameMenu.showModal()
  gameMenu.scrollTop = 0
}
gameMenu.onclose = () => { session.resized = true }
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
  if (session.mode !== 'result') return
  session.authorization = null
  session.runName = ''
  drop(false)
  session.r = run
  session.frames = prefix
  stepper.acc = -1
  updateHud()
}
session.pullback = 0
welcome.hidden = reviewing || continued
function startAudio(event) {
  if (welcome.hidden && session.mode === 'ready' && !document.hidden && !reviewing) sound.unlock(!!event?.isTrusted)
}
function showStart() {
  session.pullback = quietMotion.matches ? 0 : 0.62
  session.resized = true
}
function showWelcome() {
  sound.pauseMusic(true)
  sound.ambience()
  welcome.hidden = false
  welcome.focus({ preventScroll: true })
  session.resized = true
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
  session.resized = true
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
let workshop
const collection = $('collection')
function select({ model, color, outfit }) {
  session.selectedModel = model
  scene.setType(model, outfit)
  scene.setColor(color)
  $('modelIcon').src = '/models/' + model + '.png'
  $('choose').style.setProperty('--suit', color)
  $('choose').title = tr('Skistua · ') + (outfit ? tr('Min hopper') : tr(models[model][0]))
  session.resized = true
}
function refreshSkier() {
  if (session.mode === 'ready' && !session.replay) select(playableWardrobe())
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
  if (session.mode !== 'ready') return
  session.start = Math.round(clamp(v, -9, 9) * 100) / 100
  if (jump) session.start = Math.round(session.start)
  $('slider').value = session.start
  $('slider').ariaValueText =
    session.start === 0
      ? tr('Midten')
      : (sport === 'race'
          ? (Math.abs(session.start) * METRE * 100).toFixed(2).replace('.', decimal)
          : Math.round(Math.abs(session.start) * METRE * 100)) +
        tr(' cm til ') + (session.start < 0 ? tr('venstre') : tr('høyre'))
  if (!jump)
    document.querySelector('.aim label').textContent =
      session.start === 0 ? tr('Velg startposisjon') : $('slider').ariaValueText
  if (jump) {
    document.querySelector('.aim label').textContent = $('slider').ariaValueText =
      tr('Startbom ') + (10 + session.start) + tr(' av 19')
    jumpPanel?.preview(10 + session.start)
  }
  session.r = createRun(session.start)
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
  session.pullback = 0
  $('wind').hidden = !jump || !['ready', 'run'].includes(next)
  if (jump && next === 'ready') {
    showWind(EDGE)
    jumpPanel?.ready()
  }
  $('steer').classList.remove('learnt')
  session.mode = next
  fjell?.change(next, session.replay)
  if (next !== 'coast') {
    $('hud').style.removeProperty('--zoom')
    $('hud').classList.remove('timed')
  }
  document.body.dataset.mode = session.mode
  $('hud').hidden = session.mode === 'ready' || session.mode === 'result' || session.mode === 'countdown'
  $('fallCombo').hidden = true
  $('liveBonus').hidden = true
  $('liveSpin').dataset.turn = ''
  $('steer').hidden = session.replay || session.mode !== 'run' || (jump && !session.r.took)
  $('takeoff').hidden = !jump || session.mode !== 'run' || session.replay || session.r.took
  $('replayCamera').hidden = !session.replay || session.mode !== 'run'
  $('exitReplay').textContent = tr('Avslutt reprise')
  $('exitReplay').hidden = !session.replay || session.mode === 'result'
  $('lapLabel').textContent = session.replay ? tr('Reprise') : jump ? tr('Til kanten') : free ? tr('Poeng') : tr('Tid')
}
let movieFile
session.cuts = []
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
  if (!session.replay || session.mode !== 'run') return ''
  return replayShot(cameraChoice, session.r, session.frames, session.cuts, quietMotion.matches)
}
function clearMovie() {
  movieFile = null
  if ($('saveMovie').href) URL.revokeObjectURL($('saveMovie').href)
  $('saveMovie').removeAttribute('href')
  $('movieLinks').hidden = $('movieNote').hidden = true
  $('movie').disabled = false
}
function exitMovie() {
  session.cancelFilm?.()
  session.cancelFilm = null
  $('cinema').close()
  sound.setLobby(true)
  session.resized = true
  shell.retime()
}
$('skipMovie').onclick = exitMovie
$('cinema').oncancel = (e) => {
  e.preventDefault()
  exitMovie()
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden && session.cancelFilm) exitMovie()
})
$('movie').onclick = () => {
  if (!session.cuts.length || session.cancelFilm) return
  clearMovie()
  sound.setLobby(false)
  $('cinema').showModal()
  session.cancelFilm = playFilm({
    scene,
    frames: session.frames,
    cuts: session.cuts,
    mountain,
    canvas: $('screen'),
    caption: jump ? venue.hill.name : free ? mountain.name : 'Granskaret',
    score: $('resultTitle').textContent,
    done(blob) {
      session.cancelFilm = null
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
  session.endReplay = null
  delete $('view').dataset.shot
  session.runningOut = false
  clearMovie()
  session.cuts = []
  sound.hush()
  session.attempt++
  all('dialog[open]').forEach((d) => d.close())
  session.paused = session.replay = false
  stepper.acc = session.post = 0
  pose.cut()
  session.inputs = []
  session.frames = []
  clear()
  document.activeElement?.blur()
  change('ready')
  refreshSkier()
  place(session.start)
  sound.ambience()
}
async function requestStart() {
  if (session.mode !== 'ready' || $('drop').disabled) return
  if (fjell?.event || venue.practice) {
    session.authorization = null
    session.runName = ''
    return drop(false, !jump)
  }
  if (!session.playerName) return askName(true)
  const id = session.attempt, name = session.playerName, position = session.start, model = session.selectedModel
  clear()
  $('drop').disabled = true
  const timer = setTimeout(() => { $('dropText').textContent = tr('Kobler til …') }, 250)
  let label = tr('Slipp hopperen')
  let offline = false
  try {
    const auth = await openRun(competition, name, position, model)
    if (id !== session.attempt || document.hidden || document.querySelector('dialog[open]') ||
        session.start !== position || model !== session.selectedModel || name !== session.playerName) return
    session.authorization = auth
    session.runName = name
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
    session.authorization = null
    session.runName = name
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
session.countdown = 0
session.duration = 0
session.played = false
function drop(again = false, staged = false) {
  session.runningOut = false
  session.endReplay = null
  delete $('view').dataset.shot
  session.podium = 0
  session.completeAt = 0
  sound.hush()
  document.activeElement?.blur()
  sound.setLobby(false, !again)
  sound.unlock()
  sound.leaveGate()
  clear()
  $('results').close()
  session.replay = again
  if (session.replay) setReplayCamera('auto')
  if (!session.replay) {
    session.attempt++
    session.frames = []
    session.inputs = []
    session.personal = false
    $('message').textContent = ''
    $('retryScore').hidden = true
    $('crashScore').hidden = true
    $('retryFall').hidden = true
    session.fallDetails = null
  }
  session.r = createRun(session.start)
  session.trigger = false
  session.quiet = session.lastHit = 0
  session.post = session.dir = 0
  stepper.acc = -0.21
  session.paused = false
  if (jump) {
    $('push').disabled = false
    $('pushLabel').textContent = tr('Sats · ett trykk')
  }
  if (staged) {
    session.duration = session.played || quietMotion.matches ? 2 : 2.65
    session.countdown = 0
    stepper.acc = 0
    change('countdown')
    return
  }
  change('run')
  if (free) sound.tone(425)
  else if (!session.replay) sound.raceStart(jump)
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
  session.r = session.frames[Math.max(0, session.frames.length - 162)]
  stepper.acc = 0
}
function pop() {
  if (!jump && session.mode === 'run' && !session.paused && !session.replay) session.trigger = true
}
// One thumb owns the pad through takeoff. The other can still steer.
const hopButton = $('pop')
if (touch.matches)
  hopButton.setAttribute('aria-description', tr('Hold for å løfte skituppen. Dra opp for å senke den.'))
hopButton.onpointerdown = (e) => {
  if (!touch.matches) return pop()
  if (jump || session.mode !== 'run' || session.paused || session.replay) return
  if (pad.down(e.pointerId, e.clientY, session.r)) hopButton.setPointerCapture(e.pointerId)
}
hopButton.onpointermove = (e) => pad.move(e.pointerId, e.clientY)
hopButton.onlostpointercapture = release
hopButton.onclick = (e) => {
  if (e.detail) return
  if (touch.matches && session.r.air && session.mode === 'run' && !session.replay && !session.paused) {
    pad.down('activate', 0, session.r)
    pad.release('activate', false)
  } else pop()
}
function takeoff() {
  if (jump && !session.replay && session.mode === 'run' && !session.r.took && session.r.trigger === null) session.trigger = true
}
$('push').onpointerdown = takeoff
$('push').onclick = takeoff
$('exitReplay').onclick = () => {
  sound.hush()
  if (session.frames.at(-1)?.status === 'finished' && !endless) session.post = jump ? 1.46 : 3.8
  else if (session.frames.at(-1)?.status === 'crash') session.post = Math.max(session.post, 0.95)
  finish()
}
all('.back').forEach((b) => (b.onclick = reset))
function finish() {
  const result = session.frames.at(-1)
  if (!result) return
  session.r = result
  const won = endless ? session.r.points > 0 : session.r.status === 'finished'
  sound.ambience()
  clear()
  const points = jump ? jumpScore(session.r) : null
  const score = free ? session.r.points : jump ? points?.total : session.r.ms
  const violent = !!collision(session.r, mountain)?.dynamic
  $('fallReplay').hidden = !violent
  $('results').classList.toggle('with-fall', violent)
  if (!session.replay && (!localRun() || venue.practice) && won && isBetter(score, session.best)) {
    session.best = score
    session.personal = true
    storage.setItem(bestKey, session.best)
    bestUI()
  }
  $('resultLabel').textContent = won
    ? session.personal
      ? tr('Ny lokal rekord')
      : jump
        ? tr('Stående landing')
        : tr('I mål')
    : jump
      ? tr('Fall · hoppet teller ikke')
      : free
        ? tr('Brutt · ') + clock(session.r.points) + tr(' før fallet')
        : tr('Brutt etter ') + clock(session.r.ms)
  $('resultTitle').textContent = won ? clock(score) : tr(session.r.reason)
  if (endless) {
    const label = session.r.status === 'crash' ? tr(session.r.reason) : session.r.manual ? tr('Tur avsluttet') : tr('Tiden er ute')
    $('resultLabel').textContent = (session.personal ? tr('Ny lokal rekord · ') : '') + label
    $('resultTitle').textContent = clock(score)
  }
  $('distance').textContent = metres(Math.round(Math.min(LENGTH, session.r.s) * METRE * 100))
  $('top').textContent = Math.round(session.r.top * KPH) + tr(' km/t')
  $('jump').textContent = metres(Math.round(session.r.longest * METRE * 100))
  if (jump) {
    $('distance').textContent = metres(session.r.cm)
    showJump(points, quietMotion.matches)
    $('technique').hidden = false
    $('technique').classList.add('jumpAdvice')
    $('technique').textContent = technique(session.r)
    if (!session.replay) jumpPanel?.finish(session.r, points, session.inputs, session.personal)
    $('jump').textContent = session.r.trigger === null ? tr('Ingen') : Math.round(session.r.quality * 100) + ' %'
  }
  $('share').hidden = !won || localRun()
  const habitNext = $('habitNext')
  const habitDone = $('habitDone')
  const habitRemind = $('habitRemind')
  // Keep habit CTAs after a reprise — only refresh them on a real finish.
  if (!session.replay && !localRun() && (won || endless)) {
    const habit = recordFinishedRun(sport, {
      score,
      best: session.personal,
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
  } else if (!session.replay && habitNext) {
    habitNext.hidden = true
    if (habitDone) habitDone.hidden = true
    if (habitRemind) habitRemind.hidden = true
  }
  if (violent) {
    $('crashScore').hidden = false
    $('fallRank').hidden = localRun()
    if (!endless) $('resultLabel').textContent = tr(session.r.reason)
    if (!session.fallDetails && scene.fall?.settled) session.fallDetails = scene.fall.score()
    showFall(session.fallDetails, endless)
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
        session.r.cm === targetMs
          ? tr('Dødt løp!')
          : session.r.cm > targetMs
            ? tr('Du hoppet ') + metres(session.r.cm - targetMs) + tr(' lenger!')
            : tr('Du manglet ') + metres(targetMs - session.r.cm) + '.'
    } else {
      const seconds = (Math.abs(targetMs - session.r.ms) / 1000).toFixed(3).replace('.', decimal)
      $('duelResult').textContent =
        session.r.ms === targetMs
          ? tr('Dødt løp!')
          : session.r.ms < targetMs
            ? tr('Du slo tiden med ') + seconds + ' s!'
            : tr('Du var ') + seconds + tr(' s bak.')
    }
  }
  if (won && !session.replay && session.runName && session.authorization && session.mode !== 'coast') sendScore()
  if (!session.replay) session.cuts = highlights(session.frames, mountain).map(cut => ({ ...cut, title: tr(cut.title) }))
  session.orbitTime = 0
  session.completeAt = 0
  if (!session.replay && (!points || quietMotion.matches)) completeScore()
  session.runningOut = jump && won
  change('result')
  session.resized = true
  $('results').classList.toggle('record-run', session.personal && !session.replay)
  $('results').classList.toggle('has-points', !!points)
  if (!session.replay) $('results').setAttribute('data-burst', '')
  if (!session.replay) fjell?.finish({ start: session.start, frames: session.frames, inputs: session.inputs, personal: session.personal })
  coach?.result(session.frames, session.personal, session.replay, session.start)
  $('results').showModal()
  $('results').scrollTop = 0
  $('again').focus({ preventScroll: true })
}
session.pauseOrbit = 0
const photo = photoMode($('view'), () => { session.resized = true }, drawPaused)
function drawPaused() {
  const launch = session.mode === 'countdown' ? dropFrame(session.countdown, session.duration, quietMotion.matches, true) : null
  const state = scene.frame(session.r, 'paused', session.elapsed)
  state.post = session.post
  state.replay = session.replay
  state.frames = session.frames
  state.orbit = session.pauseOrbit
  state.photo = photo()
  state.launch = launch
  scene.draw(state)
}
$('graphics').addEventListener('graphicschange', () => {
  session.resized = true
})
function pause() {
  if (!['countdown', 'run', 'coast'].includes(session.mode) || session.paused) return
  session.paused = true
  session.pauseOrbit = 0
  session.resized = true
  sound.pauseMusic(true)
  sound.hush()
  clear()
  sound.ambience()
  $('bank').hidden = !endless || session.replay || session.mode !== 'run' || !session.r.tick
  $('pauseMenu').showModal()
}
$('bank').onclick = () => {
  if (!endless || session.replay || session.mode !== 'run' || !session.r.tick) return
  session.r.status = 'finished'
  session.r.manual = true
  session.frames[session.r.tick - 1] = { ...session.frames.at(-1), status: 'finished', manual: true }
  $('graphics').close()
  gameMenu.close()
  $('pauseMenu').close()
  finish()
}
$('stop').onclick = pause
$('pauseMenu').onclose = () => {
  $('bank').hidden = true
  sound.pauseMusic(false)
  session.paused = false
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
bindBoard()


bindControls()

function advance() {
  if (session.replay) {
    session.r = session.frames[session.r.tick]
    return session.r
  }
  const input = fjell?.releaseOnly ? 0 : jump
    ? session.trigger
      ? 2
      : session.r.took
        ? -pitchInput() || steer()
        : 0
    : controls(steer(), pitchInput(), pad.takeImpulse() || session.trigger)
  session.trigger = false
  if (input !== session.dir) {
    session.inputs.push([session.r.tick, input])
    session.dir = input
  }
  taps.clear()
  step(session.r, session.dir)
  if (session.dir >= 11) {
    if (!session.r.air) pad.clear()
    session.dir -= 16
  }
  if (session.dir === 2) session.dir = 0
  const frame = recordSnowFrame(session.r, session.frames.at(-1), session.elapsed)
  session.frames.push(frame)
  return frame
}
function coast() {
  // Persist before the crash camera or finish animation can be skipped or closed.
  if (!session.replay && session.runName && session.authorization && (endless ? session.r.points > 0 : session.r.status === 'finished')) sendScore()
  change('coast')
  if (!jump && session.r.status === 'finished') {
    $('lapLabel').textContent = session.replay ? tr('Reprise · Mål') : free ? tr('I dalen · +100') : tr('Sluttid')
    $('hud').classList.add('timed')
    $('cue').hidden = true
  }
  if (collision(session.r, mountain)?.dynamic) {
    $('lapLabel').textContent = session.replay ? tr('Reprise') : session.r.swept ? tr('Løssnøskred') : tr('Krasjkamera')
    if (session.replay) return
    if (session.runName && session.authorization) registerFall()
    $('exitReplay').hidden = false
    $('exitReplay').textContent = tr('Hopp over')
  }
}
session.runningOut = false
session.endReplay = null
session.podium = 0
session.completeAt = 0
createLoop()
bindDebug()
// Build effect pipelines behind the loading label (?prewarm=0 skips, for A/B).
async function load() {
  shell.host = scene
  try {
    await scene.ready
    if (params.get('prewarm') !== '0')
      await scene.prewarm(warmupStates({ createRun, step, record: recordSnowFrame, start: session.start, jump }))
  } catch (error) {
    console.warn('[lommehopp] prewarm skipped', error)
  }
}
shell.boot()

bindReview()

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
bindShare()
