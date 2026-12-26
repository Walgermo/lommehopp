import { deadline } from './core/deadline.js'
import { startupStage } from './startup.js'
import { bindPause } from './pause-menu.js'
import { setupFjell } from './fjell.js'
import { freerideCoach } from './fri-coach.js'
import { language, decimal, translatePage, t as tr } from './i18n.js'
import './drop.css'
import { modeHelp } from './mode-help.js'
import { cycleCamera, cameraLabels } from './ski-camera.js'
import { storage, sessionOnly } from './storage.js'
import { venue } from './jump-hills.js'
import { jumpUI } from './jump-ui.js'
import './jump-ui.css'
import { hopPad } from './hop-pad.js'
import { dailySeed } from './freeride.js'
import { winterMenus } from './menu-snow.js'
import { graphics } from './graphics.js'
import { setupRideMusic } from './music.js'
import { makeScene } from './scene.js'
import { recordSnowFrame } from './edge-spray.js'
import { warmupStates } from './effect-warmup.js'
import { EDGE, jumpWind } from './jump.js'
import { models } from './models.js'
import { playableWardrobe } from './wardrobe-play.js'
import { clamp, METRE } from './physics.js'
import { modePicker } from './mode-picker.js'
import { readPinnedNext, modeHref, modeLabel, todayChallenge, weekRunCount } from './habit.js'
import { currentProfile } from './rewards.js'
import { decoratePicker } from './progress-ui.js'
import * as sound from './audio.js'
import { session } from './game/session.js'
import { $, all } from './game/dom.js'
import { params, home, jump, free, endless, seed, mountain, sport, currentBoard, legacyDuel, createRun, step, bestKey, metres, clock, discipline } from './game/discipline.js'
import { bindShare } from './game/share.js'
import { bindReview } from './game/review.js'
import { game, provide } from './game/context.js'
import { bindDebug } from './game/debug.js'
import { shell, stepper, createLoop } from './game/loop.js'
import { updateHud } from './game/hud.js'
import { clear, bindControls } from './game/controls.js'
import { bindBoard } from './game/board.js'
import { bindReplay } from './game/replay.js'
import { drop, bindRun } from './game/run.js'
import { bindPauseMenu } from './game/pause.js'
// Bindings of this module used by src/game/ modules (read lazily).
provide(game, {
  select: () => select,
  place: () => place,
  scene: () => scene,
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
  load: () => load,
  fjell: () => fjell,
  showWind: () => showWind,
  enterGame: () => enterGame,
  bestUI: () => bestUI,
  jumpPanel: () => jumpPanel,
  localRun: () => localRun,
  targetMs: () => targetMs,
  refreshSkier: () => refreshSkier,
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
modes.find((link) => link.dataset.sport === discipline.menu).setAttribute('aria-current', 'page')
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
startupStage('renderer')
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
bindPause(discipline.menu, () => !sound.enabled)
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
  const dailyDone = profile?.last === challenge.day
  const highlight = profile && !dailyDone ? challenge.mode : ''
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
  if (pinned) {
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
  const prior = session.start
  session.start = Math.round(clamp(v, -9, 9) * 100) / 100
  if (jump) {
    session.start = Math.round(session.start)
    if (session.start !== prior && !reviewing) sound.gateStep(session.start)
  }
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
bindReplay()
bindRun()
bindPauseMenu()
bindBoard()


bindControls()

session.runningOut = false
session.endReplay = null
session.podium = 0
session.completeAt = 0
createLoop()
bindDebug()
// Build effect pipelines behind the loading label (?prewarm=0 skips, for A/B).
async function load() {
  shell.host = scene
  startupStage('models')
  try {
    await deadline(scene.ready, 15000, 'Start models')
  } catch (error) {
    console.warn('[lommehopp] starting without every model', error)
  }
  startupStage('warm-up')
  try {
    if (params.get('prewarm') !== '0')
      await scene.prewarm(warmupStates({ createRun, step, record: recordSnowFrame, start: session.start, jump }))
  } catch (error) {
    console.warn('[lommehopp] prewarm skipped', error)
  }
  startupStage('first frame')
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
