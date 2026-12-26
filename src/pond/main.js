import { bindPause, quickRetry } from '../pause-menu.js'
import { language, translatePage, t as tr } from '../i18n.js'
import { currentProfile } from '../rewards.js'
import { storage, sessionOnly } from '../storage.js'
import { nickname } from '../nickname.js'
import { courseBoard } from '../course-board.js'
import { createAudio } from './audio.js'
import { HZ, MAX_TICKS, courseRun, gatesFor, ENTRY, EXIT, SAFE, SWEET, GATES } from './physics.js'
import { stepWithTrail, TRAIL_TICKS } from './wake.js'
import { renderPose } from '../core/fixed-step.js'
import { ABORT, createShell } from '../core/shell.js'
import { snapshotRun } from '../debug-api.js'
import { resolveWeatherName } from '../graphics.js'
import { photoMode } from '../photo.js'
import { bindHabitResults } from '../habit-ui.js'
import { METRE } from '../physics.js'
import { gatePractice, gateReport } from './challenge.js'
import { pondTour, tourWords } from './tour.js'
import { createInput } from '../input/index.js'
const habitUi = bindHabitResults({
  mode: 'pond',
  path: '/vannsklie.html',
  getScore: () => result?.score || 0,
})

translatePage(document, tourWords)
const tour = pondTour()
const layout = document.getElementById('pondLayout')
const local = () => layout.value !== 'classic'
let practicing = false
let pace,
  focusGate,
  reviewEnd,
  courseBest = 0
const { startRun, saveRun, leaders } = courseBoard('pond')
const $ = (id) => document.getElementById(id)
const num = new Intl.NumberFormat(language).format
const meters = (d) => num(Math.round(d * METRE * 100) / 100) + ' m'
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const audio = createAudio()
const silentHandoff = location.hash === '#fortsett-stille'
if (silentHandoff) history.replaceState(history.state, '', location.pathname + location.search)
let muted = storage.getItem('sound') === 'off' || silentHandoff
let phase = 'loading',
  r = courseRun(layout.value),
  view,
  ticket,
  inputs,
  result
// The shared mode shell (src/core/shell.js) runs the frame loop on a
// tick-unit clock; the rider is drawn between the last two ticks.
const shell = createShell(
  {
    name: 'pond',
    load,
    fail,
    pre: drawPaused,
    throttle,
    simulating: active,
    rate: () => (reviewEnd ? 0.5 : 1),
    canStep: () => !r.done,
    step,
    late,
    render,
    resize: () => drawStill(),
    pause: () => pause(),
    resume: showPauseMenu,
    dispose({ persisted }) {
      if (persisted) return
      view.dispose()
      audio.dispose()
    },
    debug: pondDebug(),
  },
  { canvas: $('view'), units: HZ, maxDelta: TRAIL_TICKS / HZ, pauseOnBlur: true },
)
const stepper = shell.clock
const pose = renderPose(['x', 'y', 's', 'v', 'vx', 'vy', 'trim', 'danger', 'pitch', 'roll', 'yaw'], {
  angles: ['pitch', 'roll', 'yaw'],
})
let time = 0,
  previousMask = 0,
  cursor = 0
let name = nickname(storage.getItem('nick'))
const controls = { ArrowUp: 1, ArrowDown: 2, ArrowLeft: 4, ArrowRight: 8, KeyW: 1, KeyS: 2, KeyA: 4, KeyD: 8 }
// Pads press the same keys, so their runs record the same four-bit masks.
createInput({ legend: ['steer', 'tilt', 'jump', 'pause', 'restart'], labels: { jump: 'Start' } })
const held = new Map()
const buttons = [...document.querySelectorAll('[data-bit]')]
let mask = 0
function control(key, bit) {
  if (bit) held.set(key, bit)
  else held.delete(key)
  mask = 0
  for (const value of held.values()) mask |= value
  for (const b of buttons) b.classList.toggle('held', !!(mask & +b.dataset.bit))
}
function change(next, soundMode = next) {
  held.clear()
  control()
  phase = document.body.dataset.phase = next
  for (const id of ['lodge', 'leaders', 'help', 'brand']) $(id).hidden = next !== 'ready'
  for (const id of ['points', 'hud', 'pause']) $(id).hidden = next !== 'play'
  $('filmTitle').hidden = $('exitReplay').hidden = next !== 'replay'
  if (local()) $('leaders').hidden = true
  if (next === 'result') $('resultAudio').append($('audioControls'))
  else $('exitReplay').before($('audioControls'))
  audio.update(r, soundMode)
  shell.retime()
  if (next === 'play') hud()
  if (next !== 'pause') view.draw(r, time, phase)
}
function reset(next, drill = false) {
  practicing = drill
  view.reset()
  stepper.acc = time = previousMask = cursor = 0
  r = drill ? gatePractice(result, inputs, focusGate, stepWithTrail) : courseRun(layout.value, tour.format())
  audio.reset(drill ? r : null)
  time = r.tick / HZ
  pace = next === 'play' && !drill ? tour.ghost() : null
  reviewEnd = 0
  change(next)
}
function ready() {
  showBest()
  reset('ready')
  $('drop').focus({ preventScroll: true })
}
const playerKey = (value) => value.normalize('NFKC').toLowerCase()
function personalBest() {
  if (!name) return 0
  if (local()) return courseBest
  return Math.max(courseBest, Number(storage.getItem('pond-best-' + playerKey(name))) || 0)
}
function showBest() {
  courseBest = tour.load(playerKey(name))
  $('nameInfo').hidden = local()
  const best = personalBest()
  $('best').textContent = best ? tr('Lokal rekord · ') + num(best) + ' p' : tr('Fem porter · Én tur')
}
function setName(value) {
  name = value
  $('name').textContent = name
  $('name').hidden = !name
  showBest()
}
function edit(start, error = '') {
  $('nameError').hidden = !error
  $('nameError').textContent = error
  $('nick').value = name
  $('nick').setCustomValidity('')
  $('confirm').textContent = start ? tr('Slipp hopperen') : tr('Lagre navn')
  $('player').showModal()
  if (matchMedia('(pointer: fine)').matches) $('nick').select()
  $('identity').onsubmit = (event) => {
    event.preventDefault()
    const value = nickname($('nick').value)
    if (!value) {
      $('nick').setCustomValidity(tr('Bruk 1–16 tegn med minst én bokstav eller ett tall.'))
      $('nick').reportValidity()
      return
    }
    setName(value)
    storage.setItem('nick', value)
    const profile = currentProfile()
    if (profile && value !== profile.name) storage.setItem('lh-outfit-dirty', profile.id)
    $('player').close()
    if (start) begin()
  }
}
$('nick').oninput = () => {
  $('nick').setCustomValidity('')
  $('nameError').hidden = true
  $('nameError').textContent = ''
}
$('name').onclick = () => edit(false)
let music = storage.getItem('music') !== 'off'
bindPause('pond', () => muted)
quickRetry(() => $('reset').click())
function updateMusic() {
  audio.setMusic(music)
  $('music').setAttribute('aria-pressed', String(music))
  $('music').ariaLabel = $('music').title = music ? tr('Slå av musikk') : tr('Slå på musikk')
}
$('music').onclick = () => {
  music = !music
  storage.setItem('music', music ? 'on' : 'off')
  updateMusic()
  if (music && !muted) audio.unlock()
}
updateMusic()
$('music').hidden = false
function sound() {
  const silentReturn = muted && (sessionOnly('sound') || silentHandoff)
  for (const link of document.querySelectorAll('a[href^="/#modus"]'))
    link.href = silentReturn ? '/#modus-stille' : '/#modus'
  audio.setMuted(muted)
  $('sound')
    .querySelector('use')
    .setAttribute('href', muted ? '#off' : '#on')
  $('sound').ariaLabel = $('sound').title = muted ? tr('Slå på lyd') : tr('Slå av lyd')
}
$('sound').onclick = () => {
  muted = !muted
  storage.setItem('sound', muted ? 'off' : 'on')
  sound()
  if (!muted) audio.unlock()
}
sound()
$('sound').hidden = false
setName(name)
layout.onchange = $('pondFormat').onchange = () => {
  showBest()
  reset('ready')
}
function row(label, detail, points) {
  const li = document.createElement('li'),
    span = document.createElement('span'),
    strong = document.createElement('strong')
  span.textContent = label
  if (detail) {
    const sub = document.createElement('i')
    sub.textContent = detail
    span.append(sub)
  }
  strong.textContent = num(points) + ' p'
  li.append(span, strong)
  return li
}
let boardRequest = 0
async function showBoard(period = 'day') {
  const request = ++boardRequest
  if (!$('board').open) $('board').showModal()
  $('board').scrollTop = 0
  $('scores').replaceChildren()
  $('message').textContent = tr('Henter resultater …')
  for (const b of document.querySelectorAll('[data-period]'))
    b.setAttribute('aria-pressed', String(b.dataset.period === period))
  try {
    const scores = await leaders(period)
    if (request !== boardRequest) return
    $('message').textContent = scores.length ? '' : tr('Ingen resultater ennå. Bli den første!')
    $('scores').replaceChildren(
      ...scores.map((entry) => {
        const li = row(entry.name, '', entry.score)
        li.dataset.rank = entry.rank
        li.classList.toggle('me', playerKey(entry.name) === playerKey(name))
        return li
      }),
    )
  } catch (e) {
    if (request === boardRequest) $('message').textContent = e.message
  }
}
$('leaders').onclick = $('ranking').onclick = () => showBoard()
for (const b of document.querySelectorAll('[data-period]')) b.onclick = () => showBoard(b.dataset.period)
$('board').onclose = () => {
  if (location.hash === '#toppliste')
    history.replaceState(history.state, '', location.pathname + location.search)
}
if (location.hash === '#toppliste') showBoard()

async function begin() {
  if (phase !== 'ready' || $('drop').disabled || document.querySelector('dialog[open]')) return
  audio.unlock()
  if (!name) return edit(true)
  const label = $('drop').querySelector('span')
  $('drop').disabled = $('name').disabled = true
  label.textContent = tr('Gjør klar …')
  layout.disabled = $('pondFormat').disabled = true
  ticket = local() ? {} : await startRun(name)
  layout.disabled = $('pondFormat').disabled = false
  $('drop').disabled = $('name').disabled = false
  label.textContent = tr('Slipp hopperen')
  if (document.hidden || document.querySelector('dialog[open]')) return
  if (ticket.taken) return edit(true, ticket.error)
  inputs = []
  document.activeElement.blur()
  reset('play')
}
$('drop').onclick = begin
let photoDirty = false
const drawStill = () => view.draw(r, time, phase === 'pause' ? 'play' : phase, photo())
const photo = photoMode(
  $('view'),
  () => {
    photoDirty = true
  },
  drawStill,
)
function pause() {
  if (phase !== 'play') return
  change('pause')
  $('pauseMenu').showModal()
}
$('pause').onclick = pause
$('resume').onclick = () => $('pauseMenu').close()
$('pauseMenu').onclose = () => {
  if (phase === 'pause' && !document.hidden) change('play')
}
$('reset').onclick = () => {
  $('pauseMenu').close()
  if (practicing) return reset('play', true)
  ready()
  begin()
}
$('help').onclick = $('instructions').onclick = () => $('guide').showModal()
for (const b of document.querySelectorAll('.close,.closeGuide')) b.onclick = () => b.closest('dialog').close()
for (const b of buttons) {
  b.onpointerdown = (e) => {
    if (e.button !== 0 || phase !== 'play') return
    e.preventDefault()
    b.setPointerCapture(e.pointerId)
    control(e.pointerId, +b.dataset.bit)
  }
  b.onpointerup = b.onpointercancel = b.onlostpointercapture = (e) => control(e.pointerId, 0)
}
window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || e.target.tagName === 'INPUT') return
  if (e.code === 'KeyB' && !e.repeat) return $('music').click()
  if (e.code === 'KeyF' && $('pauseMenu').open && !$('guide').open && !photo() && !e.repeat)
    return $('photoMode').click()
  if (document.querySelector('dialog[open]')) return
  if (e.code === 'KeyT' && !local() && phase === 'ready' && !e.repeat) return showBoard()
  if (e.code === 'KeyR' && phase === 'play' && !e.repeat) return practicing ? endPractice() : ready()
  if (phase === 'play' && controls[e.code]) {
    e.preventDefault()
    if (!e.repeat) control(e.code, controls[e.code])
  } else if (e.code === 'Escape' && (phase === 'play' || phase === 'replay')) {
    e.preventDefault()
    if (!e.repeat) phase === 'play' ? pause() : endReplay()
  } else if (e.code === 'Space' && phase === 'ready' && e.target === document.body) {
    e.preventDefault()
    if (!e.repeat) begin()
  }
})
window.addEventListener('keyup', (e) => {
  if (held.has(e.code)) control(e.code, 0)
})
// Pause on blur, a hidden tab and device loss comes from the shell.
function showPauseMenu() {
  if (phase === 'pause' && !$('pauseMenu').open && !$('practiceResult').open) $('pauseMenu').showModal()
}

const markers = GATES.map((gate) => {
  const dot = document.createElement('i')
  dot.style.left = ((gate.s - ENTRY) / (EXIT - ENTRY)) * 100 + '%'
  $('track').append(dot)
  return dot
})
const scale = 0.14
$('safe').style.width = (SAFE / scale) * 100 + '%'
$('sweet').style.width = (SWEET / scale) * 100 + '%'
function text(id, value) {
  if ($(id).textContent !== value) $(id).textContent = value
}
function rewardText(snow) {
  if (practicing)
    return (
      (focusGate.offset > 0 ? '← ' : '→ ') + num(Math.round(Math.abs(focusGate.offset) * METRE * 100)) + ' cm'
    )
  if (r.crash) return tr('Plask!')
  if (r.success) {
    const clean = r.results.every((g) => g.center)
    const title = clean ? (language === 'nb' ? 'Fem blink!' : 'Perfect five!') : tr('I mål!')
    return title + ' +' + r.finishPoints
  }
  const gate = r.results.at(-1)
  if (gate && r.tick - gate.tick < 0.85 * HZ) {
    if (gate.hit) return (gate.center ? tr('Blink!') : tr('Port!')) + ' +' + num(gate.points)
    if (gate.multiplier > 1) return tr('Serien brutt')
  }
  return ticket.error && snow ? tr('Øvingsrunde uten lagring · ') + ticket.error : ''
}
function hud() {
  const snow = r.phase === 'snow'
  tour.cue(r)
  text('score', practicing ? (language === 'nb' ? 'Øving ' : 'Drill ') + (focusGate.index + 1) : num(r.score))
  $('ghostDelta').hidden = !pace || !r.entryAt
  if (pace && r.entryAt) {
    const diff = r.score - pace.run.score
    text('ghostDelta', (language === 'nb' ? 'Spor ' : 'Ghost ') + (diff > 0 ? '+' : '') + num(diff) + ' p')
  }
  text('combo', '×' + num(r.combo))
  text(
    'meters',
    r.format === 'sprint'
      ? num(Math.round(((r.exitAt || r.tick) * 10) / HZ) / 10) + ' s'
      : meters(r.distance),
  )
  $('track').style.setProperty('--progress', (r.distance / (EXIT - ENTRY)) * 100 + '%')
  markers.forEach((dot, i) => {
    dot.className = !r.results[i] ? '' : r.results[i].hit ? 'hit' : 'miss'
  })
  const reward = rewardText(snow)
  if ($('reward').textContent !== reward) {
    text('reward', reward)
    if (reward && !reduced.matches)
      $('reward').animate(
        [
          { transform: 'translate(-50%,8px) scale(.8)' },
          { transform: 'translate(-50%,0) scale(1.08)' },
          { transform: 'translate(-50%,0)' },
        ],
        { duration: 240 },
      )
  }
  $('balance').hidden = $('paddles').hidden = !!r.crash || r.success
  $('lift').disabled = snow
  $('rail').hidden = snow
  const diff = r.trim - r.target
  // Signed angle remaining before the ski leaves the supporting range.
  text('margin', snow ? '' : ' · ' + num(Math.round(((SAFE - Math.abs(diff)) * 1800) / Math.PI) / 10) + '°')
  $('needle').style.left = 50 + Math.min(49, Math.max(-49, (diff / scale) * 50)) + '%'
  $('balance').className = snow ? '' : Math.abs(diff) <= SWEET ? 'good' : r.danger > 0 ? 'danger' : ''
  text(
    'cue',
    snow
      ? tr('Hold ↑ for fart')
      : Math.abs(diff) <= SWEET
        ? tr('Perfekt balanse')
        : diff < 0
          ? tr('↓ Løft tuppen')
          : tr('↑ Senk tuppen'),
  )
  text('upLabel', snow ? tr('Fart') : tr('Senk'))
}
const advice = {
  dive: 'Tuppen gikk under. Trykk kort på ↓ for å løfte den.',
  stall: 'Tuppen kom for høyt. Trykk kort på ↑ for å senke den.',
  edge: 'Du traff kanten. Slipp svingen litt tidligere.',
  slow: 'Du mistet farten. Prøv en rettere linje.',
}
function showResult() {
  change('result')
  $('results').showModal()
  $('again').focus({ preventScroll: true })
  $('results').scrollTop = 0
}
function finish() {
  const run = (result = r)
  const record = r.score > personalBest()
  if (record && !local()) {
    storage.setItem('pond-best-' + playerKey(name), String(r.score))
  }
  text('verdict', tr(record ? 'Ny personlig rekord' : r.success ? 'I mål!' : 'Plask!'))
  $('gateStats').open = false
  for (const id of ['habitNext', 'share', 'duelResult', 'habitBeat', 'ranking']) {
    const el = $(id)
    if (el && (local() || id === 'habitBeat' || id === 'ranking')) el.hidden = local()
  }
  if (!local()) habitUi.show(r.score, record)
  text(
    'advice',
    tr(
      advice[r.crash] ??
        (r.hits === GATES.length ? 'Full serie!' : 'Du klarte vannet! Prøv å treffe alle portene.'),
    ),
  )
  text('glide', tr('Gli og balanse') + ' · ' + meters(r.distance))
  text('gates', tr('Porter') + ' · ' + r.hits + '/' + GATES.length)
  text('glidePoints', num(r.score - r.gatePoints - r.finishPoints) + ' p')
  text('gatePoints', num(r.gatePoints) + ' p')
  text('finishPoints', num(r.finishPoints) + ' p')
  const review = tour.summary(run, inputs)
  focusGate = review.focus
  const localStatus = language === 'nb' ? 'Kun lokal rekord' : 'Local record only'
  const invalid = language === 'nb' ? 'Ugyldig reprise' : 'Invalid replay'
  text('status', !local() ? tr('Lagrer på topplisten …') : review.verified ? localStatus : invalid)
  showResult()
  const start = performance.now()
  function count(now) {
    if (run !== result) return
    const t = reduced.matches ? 1 : Math.max(0, Math.min(1, (now - start) / 640))
    text('total', num(Math.round(run.score * (1 - (1 - t) ** 3))) + ' p')
    if (t < 1) requestAnimationFrame(count)
  }
  count(start)
  const status = (message) => {
    if (run === result) text('status', message)
  }
  if (!local()) saveRun(ticket, inputs, run, status).then(status)
}
$('results').onclose = () => {
  if (phase === 'result' && !$('results').open) ready()
}
$('backToCourse').onclick = () => {
  $('results').close()
  ready()
  layout.focus()
}
$('again').onclick = () => {
  $('results').close()
  ready()
  begin()
}
$('replay').onclick = () => {
  $('results').close()
  reset('replay')
}
// Practice never appends to the original input stream, saves a score or
// changes the trial film. Return to the original result even after a crash.
$('trainGate').onclick = () => {
  $('results').close()
  reset('play', true)
}
$('trainAgain').onclick = () => {
  $('practiceResult').close()
  reset('play', true)
}
function endPractice() {
  practicing = false
  $('practiceResult').close()
  endReplay()
}
$('trainBack').onclick = endPractice
$('practiceResult').oncancel = (e) => {
  e.preventDefault()
  endPractice()
}
function practiceFeedback() {
  const gate = gateReport(r)[focusGate.index]
  const delta = (gate?.points ?? 0) - focusGate.points
  let title = language === 'nb' ? 'Bom' : 'Miss'
  if (r.crash) title = tr('Plask!')
  else if (gate.bank !== focusGate.bank) {
    title = focusGate.bank
      ? language === 'nb'
        ? 'Sikt på blå'
        : 'Aim for blue'
      : language === 'nb'
        ? 'Sikt på gul'
        : 'Aim for yellow'
  } else if (gate.hit) title = gate.center ? tr('Blink!') : tr('Port!')
  text('practiceTitle', title)
  const target = gatesFor(r.course)[focusGate.index]
  const offset = r.crossings[focusGate.index] - (focusGate.bank ? target.bank : target).x
  const correction =
    gate && (!gate.center || gate.bank !== focusGate.bank)
      ? ' · ' + (offset > 0 ? '← ' : '→ ') + num(Math.round(Math.abs(offset) * METRE * 100)) + ' cm'
      : ''
  text(
    'practiceDetail',
    (language === 'nb' ? 'Port ' : 'Gate ') +
      (focusGate.index + 1) +
      ' · ' +
      num(gate?.points ?? 0) +
      ' p (' +
      (delta > 0 ? '+' : '') +
      num(delta) +
      ')' +
      correction,
  )
  view.draw(r, time, 'play')
  change('pause', 'feedback')
  $('practiceResult').showModal()
}

function replayControl() {
  if (inputs[cursor]?.[0] === r.tick) previousMask = inputs[cursor++][1]
}
$('reviewGate').onclick = () => {
  if (!focusGate) return
  $('results').close()
  reset('replay')
  const start = focusGate.tick - HZ
  while (r.tick < start && !r.done) {
    replayControl()
    stepWithTrail(r, previousMask)
  }
  audio.seek(r)
  reviewEnd = focusGate.tick + HZ / 2
  time = r.tick / HZ
  shell.retime()
}
function endReplay() {
  r = result
  time = r.tick / HZ
  showResult()
}
$('exitReplay').onclick = endReplay

function active() {
  return phase === 'play' || phase === 'replay'
}
function drawPaused() {
  if (phase !== 'pause') return false
  if (photoDirty) drawStill()
  photoDirty = false
  return true
}
// Only play and replay draw every frame; the other phases idle at 25 Hz.
function throttle() {
  if (active()) return 0
  return reduced.matches || $('board').open || $('guide').open ? Infinity : 40
}
function step() {
  if (phase === 'replay') {
    replayControl()
  } else if (mask !== previousMask) {
    if (!practicing) inputs.push([r.tick, mask])
    previousMask = mask
  }
  pose.before(r)
  stepWithTrail(r, previousMask)
  pace?.advance()
  // A held acceleration button changes function at the waterline.
  // Require a fresh press to lower the tip instead of causing an accidental dive.
  if (phase === 'play' && r.tick === r.entryAt) {
    for (const [id, bit] of held) if (bit === 1) control(id, 0)
  }
  if (practicing && (r.results.length > focusGate.index || r.crash)) {
    time = r.tick / HZ
    practiceFeedback()
    return ABORT
  }
}
function late(dt) {
  if (!active()) {
    time += dt
    return
  }
  time = r.tick / HZ
  if (reviewEnd && r.tick >= reviewEnd) {
    endReplay()
    return false
  }
  if (r.done) {
    if (practicing) practiceFeedback()
    else if (phase === 'play') finish()
    else endReplay()
    return false
  }
  if (phase === 'play') hud()
  audio.update(r, phase)
}
function render(alpha) {
  view.draw(active() ? pose.sample(r, alpha) : r, time, phase, undefined, pace?.run)
}
async function load() {
  const { makeView } = await import('./view.js')
  view = await makeView($('view'))
  shell.host = view.host
  await view.prewarm(layout.value)
  change('ready')
  $('loading').hidden = true
  $('drop').disabled = false
}
function fail(error) {
  console.error(error)
  const retry = document.createElement('button')
  retry.textContent = tr('Last inn på nytt')
  retry.onclick = () => location.reload()
  $('loading').replaceChildren(retry)
}
// Tick-locked inputs for comparing the same water interactions on both backends.
const wakeScenes = {
  entry: { tick: 430 },
  buoy: { tick: 499, start: 465, mask: 4 },
  carveLeft: { tick: 541, start: 485, mask: 4 },
  carveRight: { tick: 541, start: 485, mask: 8 },
  splash: { tick: 637, start: 510, mask: 1 },
  rings: { tick: 696, start: 510, mask: 1 },
}
const pondScenes = ['ready', 'approach', 'water', 'skim', 'shore', ...Object.keys(wakeScenes)]
function setPondScene(name) {
  if (!pondScenes.includes(name)) throw Error(name)
  if (name === 'ready') {
    ready()
    return { state: name }
  }
  ticket = { error: 'debug' }
  inputs = []
  reset('play')
  const goal = { approach: 42, water: ENTRY + 10, skim: ENTRY + 26.5, shore: EXIT - 6 }[name]
  const shot = wakeScenes[name]
  while (!r.done && (shot ? r.tick < shot.tick : r.s < goal) && r.tick < MAX_TICKS) {
    let mask = r.phase === 'snow' ? 1 : 0
    if (shot?.mask && r.tick >= shot.start) mask = shot.mask
    stepWithTrail(r, mask)
    // Rebuild the short particle and wave history for a held screenshot.
    if (r.s > ENTRY - 4 && r.tick % 8 === 0 && (shot ? r.tick < shot.tick : r.s < goal)) {
      view.draw(r, r.tick / HZ, phase)
    }
  }
  time = r.tick / HZ
  view.draw(r, time, phase)
  hud()
  return { state: name, s: r.s, phase: r.phase }
}
function pondDebug() {
  return {
    ready: () => Boolean(view) && $('loading').hidden,
    state: () => ({
      ...snapshotRun(r),
      playMode: phase,
      course: layout.value,
      format: tour.format(),
      practicing,
      weather: resolveWeatherName(location.search, storage.getItem('light')),
      tier: $('view').dataset.graphicsTier,
    }),
    camera: () => ({ follow: null, shot: phase, available: false }),
    get scenes() {
      return pondScenes
    },
    setScene: setPondScene,
  }
}
shell.boot()
