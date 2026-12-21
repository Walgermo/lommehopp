import { bindPause, quickRetry } from '../pause-menu.js'
import { t, language } from '../i18n.js'
import { storage, sessionOnly } from '../storage.js'
import { rendererPreference } from '../gpu/detect.js'
import { cameraSnapshot, snapshotRun } from '../debug-api.js'
import { createShell } from '../core/shell.js'
import { photoMode } from '../photo.js'
import { routeX } from './terrain.js'
import { crashRate } from './cinematic.js'
import { interpolator } from './interpolation.js'
import { OBJECTS } from './layout.js'
import { HZ } from './physics.js'
import { freshRun, advance, replay, encodeRun, decodeRun, watchRun, practiceFrom } from './run.js'
import { createHud } from './hud.js'
import { newGoal, observe, risk, checkpoint } from './mastery.js'
import { bindLines } from './mastery-ui.js'
import { bindBoard } from './board.js'
import { createAudio } from './audio.js'
import { bindMultiplayer } from './multiplayer.js'
import { createInput } from '../input/index.js'

const $ = (id) => document.getElementById(id)
const hud = createHud()
const board = bindBoard()
const lines = bindLines(board, practice)
let goal, retry
let photoDirty = false
const photo = photoMode(
  $('view'),
  () => {
    photoDirty = true
  },
  render,
)
const audio = createAudio()
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const silent = ['#fortsett-stille', '#toppliste-stille'].includes(location.hash)
const params = new URLSearchParams(location.search)
if (params.has('renderer') || params.has('gpu')) $('hytta').search = '?renderer=' + rendererPreference()
let muted = silent || storage.getItem('sound') === 'off'
let music = storage.getItem('music') !== 'off'
bindPause('krasj', () => muted)
quickRetry(() => {
  if (phase !== 'run' || party?.active) return
  pause()
  start()
})
let run = freshRun(),
  phase = 'loading',
  view,
  ticket,
  inputs = [],
  film,
  party,
  rivals
let starting = false,
  time = 0
// The shared mode shell (src/core/shell.js). Its tick clock steps every
// 1/pace() ticks, so slow motion stretches each tick (stride).
const shell = createShell(
  {
    name: 'krasj',
    load,
    fail,
    pre: holdFrame,
    throttle,
    update,
    simulating: live,
    stride: () => 1 / pace(),
    canStep: () => !run.done,
    step: tick,
    late,
    render: () => render(),
    resize: () => render(),
    pause(why) {
      pause()
      if (why === 'hidden' && film && !film.paused) pauseFilm()
    },
    dispose({ persisted }) {
      if (!persisted) audio.dispose()
    },
    debug: debug(),
  },
  { canvas: $('view'), units: HZ, maxDelta: 0.1, pauseOnBlur: true },
)
const keys = {
  ArrowUp: 1,
  KeyW: 1,
  ArrowDown: 2,
  KeyS: 2,
  ArrowLeft: 4,
  KeyA: 4,
  ArrowRight: 8,
  KeyD: 8,
  Space: 16,
}
// Pads press the same keys, so solo, online and replayed runs keep one mask format.
createInput({
  keys: { extra: 'KeyX' },
  menu: '.sheet',
  legend: ['steer', 'tilt', 'jump', 'pause'],
  labels: { tilt: 'Fart', jump: 'Hopp / spark' },
})
const held = new Map()
let mask = 0,
  edge = false
const frame = () => film?.shot.frame ?? run
const motion = interpolator(OBJECTS.length, 'air')
let moving = false
function cinematic() {
  if (party?.active || frame().legacy) return false
  return film ? !film.highlights && !film.camera : phase === 'run'
}
function pace() {
  if (film?.manualSpeed) return film.speed
  return cinematic() ? crashRate(frame(), reduced.matches) : 1
}
function control(owner, value) {
  if (value === 16 && !(mask & 16)) edge = true
  if (value) held.set(owner, value)
  else held.delete(owner)
  mask = 0
  for (const bit of held.values()) mask |= bit
  hud.held(mask)
}
function readAction() {
  const action = edge ? mask | 16 : mask
  edge = false
  return action
}
function release() {
  held.clear()
  control()
  edge = false
}
function change(next) {
  phase = next
  moving = false
  release()
  shell.clock.acc = 0
  hud.update(frame(), phase, muted, music)
  audio.update(frame(), phase, pace())
  shell.retime()
}
function sound() {
  if (phase !== 'loading' || muted) audio.mute(muted)
  audio.setMusic(music)
  const quiet = muted && (silent || sessionOnly('sound'))
  $('hytta').hash = quiet ? 'fortsett-stille' : ''
  for (const a of document.querySelectorAll('a[href^="/#modus"]'))
    a.href = quiet ? '/#modus-stille' : '/#modus'
  hud.update(frame(), phase, muted, music)
}
function render() {
  hud.update(frame(), phase, muted, music)
  const image = moving ? motion.sample(run, shell.clock.acc * pace()) : frame()
  view.draw(image, moving ? image.tick / HZ : film?.shot.time ?? time, phase, film?.shot, photo(), rivals, cinematic())
  lines.mark(frame(), goal, phase, view.projectTarget)
}
async function start() {
  if (party?.active || starting || !view || film || phase === 'run') return
  audio.unlock()
  starting = true
  const button = $(phase === 'result' ? 'again' : phase === 'paused' ? 'restart' : 'drop')
  if (party) $('multiplayer').disabled = true
  button.disabled = true
  let entry
  try {
    entry = await board.start()
  } finally {
    if (party) $('multiplayer').disabled = false
    button.disabled = starting = false
  }
  if (party?.active || !entry || document.hidden || document.querySelector('dialog[open]')) return
  ticket = entry
  goal = newGoal()
  retry = null
  delete document.body.dataset.practice
  inputs = []
  run = freshRun()
  time = 0
  document.activeElement.blur()
  change('run')
}
function practice(pin) {
  if (starting || party?.active || film || (phase !== 'result' && !(phase === 'ready' && pin))) return
  if (pin) retry = pin.retry
  if (!retry) return
  audio.unlock()
  document.activeElement.blur()
  const restored = practiceFrom(pin?.inputs ?? inputs, retry.tick)
  inputs = restored.inputs
  run = restored.run
  time = run.tick / HZ
  ticket = null
  goal = newGoal()
  goal.retry = retry
  goal.count = run.events.length
  if (retry.kind === 'shot') goal.riskAt = run.tick
  lines.update(run, goal)
  document.body.dataset.practice = ''
  change('run')
  render()
}
function pause() {
  if (phase !== 'run') return
  if (party?.active) return release()
  change('paused')
  $('resume').focus({ preventScroll: true })
}
function resume() {
  if (phase !== 'paused' || starting) return
  audio.unlock()
  document.activeElement.blur()
  change('run')
}

const cameras = ['auto', 'follow', 'left', 'right', 'high', 'close']
const angles =
  language === 'en'
    ? ['Auto', 'Follow', 'Left', 'Right', 'Drone', 'Close']
    : ['Auto', 'Følg', 'Venstre', 'Høyre', 'Drone', 'Nær']
function seek(at) {
  film.at = Math.max(0, Math.min(film.duration, at))
  film.shot = film.seek(film.at, cameras[film.camera], reduced.matches)
  $('timeline').value = Math.round((1000 * film.at) / film.duration)
}
function filmUI() {
  $('replayPause').textContent = film.paused ? '▶' : 'Ⅱ'
  $('replayPause').setAttribute('aria-pressed', String(film.paused))
  $('replaySpeed').textContent = cinematic() && !film.manualSpeed ? 'Auto' : film.speed + '×'
  $('replayCamera').textContent = angles[film.camera]
}
function play(highlights, shared = false) {
  if (starting || (!shared && phase !== 'result')) return
  film = { ...replay(run, inputs, highlights), speed: 1, paused: false, shared, highlights, camera: 0 }
  seek(0)
  filmUI()
  change('replay')
  render()
}
function exitReplay() {
  if (!film) return
  const shared = film.shared
  film = null
  if (run.legacy) {
    // Leaving the archive releases its entire renderer before the beta starts.
    shell.held = true
    history.replaceState(null, '', location.pathname + location.search)
    location.reload()
    return
  }
  if (shared) {
    run = freshRun()
    inputs = []
    time = 0
    history.replaceState(null, '', location.pathname + location.search)
  }
  change(shared ? 'ready' : 'result')
  if (party?.active) party.exitReplay()
  render()
}
function pauseFilm() {
  if (!film) return
  film.paused = !film.paused
  if (!film.paused && film.shared) audio.unlock()
  audio.update(frame(), film.paused ? 'paused' : 'replay')
  filmUI()
}
// A shared link can start before the browser allows sound. A tap on
// the replay or resuming playback supplies the required user gesture.
$('view').addEventListener('click', () => {
  if (film?.shared && !film.paused) audio.unlock()
})
$('timeline').oninput = (event) => {
  if (!film) return
  seek((film.duration * Number(event.target.value)) / 1000)
  render()
}
$('replayPause').onclick = pauseFilm
$('replaySpeed').onclick = () => {
  if (!film) return
  if (film.manualSpeed && film.speed === 1 && cinematic()) film.manualSpeed = false
  else {
    film.manualSpeed = true
    film.speed = film.speed === 1 ? 0.5 : film.speed === 0.5 ? 0.25 : 1
  }
  filmUI()
}
$('replayCamera').onclick = () => {
  if (!film) return
  film.camera = (film.camera + 1) % cameras.length
  seek(film.at)
  filmUI()
  render()
}
$('shareReplay').onclick = async () => {
  const url = location.origin + '/krasj.html' + encodeRun(inputs)
  try {
    if (navigator.share) return await navigator.share({ title: t('Krasj'), url })
    await navigator.clipboard.writeText(url)
    $('shareStatus').textContent = t('Lenke kopiert!')
  } catch (e) {
    if (e.name !== 'AbortError') $('shareStatus').textContent = t('Kunne ikke dele reprise.')
  }
}
$('drop').onclick = $('again').onclick = $('restart').onclick = start
$('leaders').onclick = $('resultLeaders').onclick = () => {
  if (!starting) board.open()
}
$('help').onclick = () => {
  if (!starting) $('helpDialog').showModal()
}
$('audio').onclick = () => {
  muted = !muted
  storage.setItem('sound', muted ? 'off' : 'on')
  sound()
}
$('music').onclick = () => {
  music = !music
  storage.setItem('music', music ? 'on' : 'off')
  sound()
}
$('lineBook').onclick = $('showLines').onclick = () => {
  if (!starting) lines.open()
}
$('practice').onclick = () => practice()
$('watchShot').onclick = () => {
  if (!goal?.shotAt || !goal.riskAt || starting || phase !== 'result') return
  play(false)
  film.manualSpeed = true
  film.speed = 0.5
  seek(goal.shotAt / HZ - 1.25)
  filmUI()
  render()
}
$('riskStars').onclick = () => {
  if (phase === 'run' && goal) risk(goal, run)
}
$('bankStar').onclick = () => {
  if (phase === 'run' && goal) goal.banked = true
}
$('pause').onclick = pause
$('resume').onclick = resume
$('full').onclick = () => play(false)
$('replay').onclick = () => play(true)
$('exitReplay').onclick = exitReplay
for (const button of document.querySelectorAll('[data-bit]')) {
  button.onpointerdown = (e) => {
    if (e.button || phase !== 'run') return
    e.preventDefault()
    button.setPointerCapture(e.pointerId)
    control(e.pointerId, Number(button.dataset.bit))
  }
  button.onlostpointercapture = button.onpointercancel = button.onpointerup = (e) => control(e.pointerId, 0)
  button.oncontextmenu = (e) => e.preventDefault()
}
window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.altKey || e.ctrlKey || document.querySelector('dialog[open]') || starting) return
  const code = e.code
  if (phase === 'run' && keys[code]) {
    e.preventDefault()
    if (!e.repeat) control(code, keys[code])
    return
  }
  if (e.repeat || phase === 'loading') return
  if (phase === 'run' && code === 'KeyX' && goal) risk(goal, run)
  if (phase === 'paused' && code === 'KeyF') $('photoMode').click()
  if (code === 'KeyB') $('music').click()
  if (code === 'Escape') {
    if (film) {
      e.preventDefault()
      exitReplay()
    } else if (party?.active) {
      e.preventDefault()
      release()
      party.requestLeave()
    } else if (phase === 'run') pause()
    else if (phase === 'paused') resume()
  }
  if (party?.active && !film) return
  if (code === 'Space' && !e.target.closest('button,a')) {
    e.preventDefault()
    if (film) pauseFilm()
    else if (phase === 'ready' || phase === 'result') start()
  }
  if (phase === 'result') {
    if (code === 'KeyR') start()
    if (code === 'KeyH') play(true)
    if (code === 'KeyF') play(false)
  }
  if (code === 'KeyT' && (phase === 'ready' || phase === 'result')) board.open()
})
window.addEventListener('keyup', (e) => {
  if (held.has(e.code)) control(e.code, 0)
})
// Blur, a hidden tab, device loss and pagehide arrive through the shell.

// A paused film and the pause screen draw nothing new (photo mode aside).
function holdFrame() {
  if (film?.paused) return true
  if (phase !== 'paused') return false
  if (photoDirty) render()
  photoDirty = false
  return true
}
function live() {
  return phase === 'run' && !film && !party?.active
}
// Let fragments settle, then leave idle results and reduced motion alone.
// The ready screen draws at most 30 Hz.
function throttle() {
  if (film || phase === 'run') return 0
  if (phase === 'result' && time - run.tick / HZ > 3) return Infinity
  if (phase === 'ready') return reduced.matches ? (time > 0.2 ? Infinity : 0) : 1000 / 30
  return 0
}
function update(dt, now) {
  if (film) {
    const at = film.at + dt * pace()
    if (at >= film.duration) {
      exitReplay()
      return false
    }
    seek(at)
  } else if (phase === 'run' && party?.active) {
    const step = party.step(now, readAction)
    if (!step) return false
    run = step.run
    inputs = step.inputs
    rivals = step.rivals
    time = run.tick / HZ
  } else if (phase !== 'run') time += dt
}
function tick() {
  motion.before(run)
  moving = true
  const action = readAction()
  if ((inputs.at(-1)?.[1] ?? 0) !== action) inputs.push([run.tick, action])
  advance(run, action)
  if (goal) observe(goal, run)
}
function late() {
  if (live()) {
    time = run.tick / HZ
    lines.update(run, goal)
    if (run.done) {
      if (goal) {
        retry ??= checkpoint(run, goal)
        lines.result(run, goal, retry, ticket?.name ?? board.nickname(), inputs)
      }
      change('result')
      board.finish(ticket, inputs, run)
      ticket = null
    }
  }
  audio.update(frame(), phase, pace())
}

const RIGHT = ['cafe', 'glass', 'interior', 'hotel', 'pier']
// Steer the actual simulation along a landmark route (debug scenes, prewarm).
function drive(r, until, right, lodge = false, log = null) {
  let mask = r.lastMask ?? 0
  while (r.s < until && !r.done) {
    if (r.tick % 9 === 0) {
      const s = r.s + r.v * 0.14
      const target = lodge && s > 136 ? -10 : routeX(s, right ? 1 : -1)
      const dx = target - r.x - 0.11 * r.vx
      const turn = Math.abs(dx) < 0.52 ? 0 : dx < 0 ? 4 : 8
      mask = turn | (!right && s > 97 && s < 119 ? 2 : 1)
      if (log && mask !== r.lastMask) log.push([r.tick, mask])
    }
    advance(r, mask)
  }
  return r
}
// Draw both routes past every landmark behind the loading label, so the
// fragments, splinters, glass and splashes they break compile here.
function warmDraws() {
  const draws = [() => view.draw(freshRun(), 0, 'ready')]
  for (const [right, marks] of [
    [false, [8, 16, 38, 84, 114, 172, 244, 346, 360, Infinity]],
    [true, [76, 94, 99, 239, 352, Infinity]],
  ]) {
    const r = freshRun()
    for (const mark of marks)
      draws.push(() => {
        drive(r, mark, right)
        view.draw(r, r.tick / HZ, r.done ? 'result' : 'run')
      })
  }
  draws.push(() => view.draw(freshRun(), 0, 'ready'))
  return draws
}
function debug() {
  const scenes = {
    ready: 0,
    early: 8,
    snowman: 16,
    fork: 38,
    creek: 84,
    bridge: 114,
    cafe: 76,
    glass: 94,
    interior: 99,
    lodge: 172,
    market: 181,
    mill: 244,
    hotel: 239,
    pier: 352,
    bell: 346,
    finish: 360,
  }
  return {
    ready: () => Boolean(view),
    state: () => ({
      ...snapshotRun(frame()),
      playMode: phase,
      multiplayer: party?.info,
      courseVersion: frame().legacy ? 1 : 2,
      practice: !!goal?.retry,
      stars: goal?.stars,
      route: frame().route?.slice(),
      hits: frame().hits,
      secondary: frame().secondary,
      rate: pace(),
      launched: !!frame().launched,
      combo: frame().combo,
      tier: $('view').dataset.graphicsTier,
      weather: view.weather,
    }),
    scenes: () => (run.legacy ? [] : Object.keys(scenes)),
    setScene(name) {
      if (party?.active || run.legacy || !Object.hasOwn(scenes, name)) throw Error(name)
      film = ticket = goal = retry = null
      lines.update(run, null)
      inputs = []
      run = freshRun()
      // Drive the actual simulation to the selected landmark. These previews
      // can be replayed locally and have no ticket for the leaderboard.
      drive(run, scenes[name], RIGHT.includes(name), name === 'lodge', inputs)
      time = run.tick / HZ
      change(name === 'ready' ? 'ready' : run.done ? 'result' : 'run')
      render()
      return { state: name, tick: run.tick }
    },
    camera: () => ({ ...cameraSnapshot(view.camera), shot: film?.shot.angle ?? phase }),
  }
}
// Multiplayer never receives a solo ticket. Its input history comes from
// the room and is replayed using the very same film/highlight controls.
function presentMatch(next, match) {
  ticket = film = goal = retry = null
  lines.update(run, null)
  run = match?.run ?? freshRun()
  inputs = match?.inputs ?? []
  rivals = next === 'run' ? [] : null
  time = run.tick / HZ
  change(next)
  render()
}
async function load() {
  sound()
  {
    const shared = decodeRun(location.hash)
    const { makeView } = shared?.legacy ? await import('./legacy/view.js') : await import('./view.js')
    view = await makeView($('view'))
    shell.host = view.host
    await view.prewarm?.(warmDraws())
    if (shared) {
      inputs = shared.inputs
      run = watchRun(inputs, shared.legacy)
      play(false, true)
    } else {
      change('ready')
      render()
    }
    if (__RUSH_ENABLED__ && !shared?.legacy) {
      party = bindMultiplayer({
        joinProfile: board.joinProfile,
        unlock: () => audio.unlock(),
        reset: () => presentMatch('ready'),
        begin: (match) => presentMatch('run', match),
        finish: (match) => presentMatch('result', match),
        play,
      }, !shared)
    }
  }
}
function fail(error) {
  console.error(error)
  const retry = document.createElement('button')
  retry.textContent = t('Last inn på nytt')
  retry.onclick = () => location.reload()
  $('loading').replaceChildren(retry)
}
shell.boot()
