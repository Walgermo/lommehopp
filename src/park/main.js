import { bindPause, quickRetry } from '../pause-menu.js'
import { language, translatePage, trickLabel, t as tr } from '../i18n.js'
import '../profile.css'
import { currentProfile } from '../rewards.js'
import { photoMode } from '../photo.js'
import { storage, sessionOnly } from '../storage.js'
import { nickname } from '../nickname.js'
import { pisteHistory } from './snow.js'
import { player } from './player.js'
import { practiceJump } from './replay.js'
import { english, scorecard } from './coach.js'
import { releaseCoach } from './timing.js'
import { meets } from './judges.js'
import { todayOslo } from '../habit.js'
import { makeAudio } from './audio.js'
import { leaders, startRun, saveRun } from './board.js'
import { bindHabitResults } from '../habit-ui.js'
import { HZ, createRun, step, height, lips, length, popWindow } from './physics.js'
import { fixedStep, renderPose } from '../core/fixed-step.js'
import { installGameDebug, snapshotRun } from '../debug-api.js'
import { resolveWeatherName } from '../graphics.js'
import { createInput } from '../input/index.js'
const habitUi = bindHabitResults({
  mode: 'park',
  path: '/triksparken.html',
  getScore: () => r?.score || 0,
})

translatePage(document, english)
const $ = (id) => document.getElementById(id)
const refreshCard = scorecard($)
let day,
  card,
  practice,
  coach = releaseCoach()
const num = new Intl.NumberFormat(language).format
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const audio = makeAudio()
const silentHandoff = location.hash === '#fortsett-stille' || location.hash === '#toppliste-stille'
if (silentHandoff)
  history.replaceState(
    history.state,
    '',
    location.pathname + location.search + (location.hash === '#toppliste-stille' ? '#toppliste' : ''),
  )
let muted = storage.getItem('sound') === 'off' || silentHandoff
// Tick-unit clock; the rider is drawn between the last two ticks. Flips and
// spins accumulate whole turns, so the angles blend along the short arc.
const stepper = fixedStep(1)
const pose = renderPose(['s', 'y', 'v', 'vy', 'pitch', 'yaw', 'roll'], {
  angles: ['pitch', 'yaw', 'roll'],
})
let r = createRun(),
  phase = 'ready',
  draw,
  ticket,
  inputs,
  previousMask,
  last = 0,
  hold = false
let name = nickname(storage.getItem('nick'))
const keys = { ArrowUp: 1, ArrowDown: 2, ArrowLeft: 4, ArrowRight: 8, Space: 16 }
// Pads press the same keys, so their runs record the same five-bit masks.
createInput({ legend: ['steer', 'tilt', 'jump', 'pause'], labels: { tilt: 'Salto', jump: 'Sats' } })
const held = new Map()
const buttons = [...document.querySelectorAll('[data-bit]')]
let mask = 0,
  popped = false
function control(id, value) {
  if (value === 16 && !(mask & 16)) popped = true
  if (value) held.set(id, value)
  else held.delete(id)
  mask = 0
  for (const bit of held.values()) mask |= bit
  for (const b of buttons) b.classList.toggle('held', !!(mask & +b.dataset.bit))
}
function change(next) {
  held.clear()
  control()
  popped = false
  phase = next
  document.body.dataset.phase = phase
  const run = phase === 'run'
  for (const id of ['points', 'live', 'pause']) $(id).hidden = !run
  for (const id of ['brand', 'help', 'leaders', 'intro']) $(id).hidden = phase !== 'ready'
  $('progress').hidden = !run && phase !== 'ready'
  for (const id of ['film', 'filmTitle', 'exitReplay']) $(id).hidden = phase !== 'replay'
  if (phase === 'result') $('resultAudio').append($('audioControls'))
  else $('exitReplay').before($('audioControls'))
  if (phase === 'replay') return
  audio.update(r, phase)
  last = performance.now()
  draw?.(r, last / 1000, phase)
}

// The map and the takeoff markers sample exactly the same hill as the skis.
// Exaggerate the three kickers so the profile reads on a small screen.
const elevation = (s) => 35 + s * 0.068 - (height(s) - (height(length) * s) / length) * 1.65
const line = Array.from({ length: length + 1 }, (_, s) => s + ',' + elevation(s)).join(' ')
$('profile').innerHTML =
  '<polyline points="' +
  line +
  '" stroke="#9fbdd8"/>' +
  lips
    .map(
      (s, i) =>
        '<g transform="translate(' +
        s +
        ' ' +
        elevation(s) +
        ')"><text y="-12">' +
        (i + 1) +
        '</text><circle r="4" fill="#102843" stroke="white"/></g>',
    )
    .join('') +
  '<path d="M355 58v-22h-14v9h14" stroke="white"/><circle id="pin" r="5" stroke="white" fill="#ff3821"/>'
const markers = [...$('profile').querySelectorAll('g circle')]
function position() {
  $('pin').setAttribute('cx', r.s)
  $('pin').setAttribute('cy', elevation(r.s))
}
const playerKey = (value) => value.normalize('NFKC').toLowerCase()
function personalBest() {
  if (!name) return 0
  const best = Number(storage.getItem('park-best-' + playerKey(name)))
  const previous = Number(storage.getItem('park-best-' + name))
  return Math.max(best || 0, previous || 0)
}
function showBest() {
  const best = personalBest()
  $('best').textContent = best ? tr('Lokal rekord · ') + num(best) + ' p' : tr('Tre hopp · Én serie')
}
function setName(value) {
  name = value
  $('name').textContent = name
  $('name').hidden = !name
  showBest()
  updateCard()
}
function updateCard() {
  day = todayOslo()
  card = refreshCard(playerKey(name), day)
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
async function begin() {
  if (!draw || phase !== 'ready' || $('drop').disabled) return
  audio.unlock()
  if (!name) return edit(true)
  const drop = $('drop')
  drop.disabled = $('name').disabled = true
  drop.querySelector('span').textContent = tr('Gjør klar …')
  ticket = await startRun(name)
  drop.disabled = $('name').disabled = false
  drop.querySelector('span').textContent = tr('Slipp hopperen')
  if (document.hidden || document.querySelector('dialog[open]')) return
  if (ticket.taken) return edit(true, ticket.error)
  updateCard()
  inputs = []
  coach = releaseCoach()
  stepper.acc = previousMask = 0
  change('run')
  document.activeElement.blur()
  hud()
}
const snow = pisteHistory()
function ready(fresh = false) {
  practice = null
  if (fresh) snow.clear()
  else snow.record(r)
  r = createRun()
  markers.forEach((m) => m.setAttribute('fill', '#102843'))
  $('trick').hidden = true
  position()
  updateCard()
  change('ready')
  $('drop').focus({ preventScroll: true })
}
// Back navigation may restore the whole document, including the old GPU texture.
window.addEventListener('pageshow', (event) => {
  if (!event.persisted) return
  for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close()
  ready(true)
})
let dirty = false
const drawStill = () =>
  phase === 'replay' ? film.redraw() : draw(r, performance.now() / 1000, phase, photo())
const photo = photoMode(
  $('view'),
  () => {
    dirty = true
  },
  drawStill,
)
function pause() {
  if (phase === 'replay') return film.pause()
  if (phase !== 'run') return
  change('pause')
  text('reset', practice ? tr('Til resultatene') : tr('Start på nytt'))
  $('pauseMenu').showModal()
}
$('pauseMenu').onclose = () => {
  if (phase === 'pause') {
    audio.unlock()
    change('run')
  }
}
$('pause').onclick = pause
$('view').addEventListener('rendererlost', () => {
  hold = true
  pause()
})
$('resume').onclick = () => $('pauseMenu').close()
$('reset').onclick = () => {
  $('pauseMenu').close()
  if (practice) returnToResults()
  else ready()
}
$('drop').onclick = begin
$('help').onclick = $('instructions').onclick = () => $('guide').showModal()
document.querySelector('.closeGuide').onclick = () => $('guide').close()
for (const b of document.querySelectorAll('.close')) b.onclick = () => b.closest('dialog').close()
let music = storage.getItem('music') !== 'off'
bindPause('park', () => muted)
quickRetry(() => {
  if (practice) return startPractice(practice.run, practice.index)
  ready()
  begin()
})
function updateMusic() {
  audio.music(music)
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
  audio.mute(muted)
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
position()
for (const b of buttons) {
  b.onpointerdown = (e) => {
    if (e.button !== 0 || phase !== 'run') return
    e.preventDefault()
    b.setPointerCapture(e.pointerId)
    control(e.pointerId, +b.dataset.bit)
  }
  b.onpointerup = b.onpointercancel = b.onlostpointercapture = (e) => control(e.pointerId, 0)
  b.oncontextmenu = (e) => e.preventDefault()
}
window.addEventListener('keydown', (e) => {
  if (e.altKey || e.ctrlKey || e.metaKey) return
  if (e.code === 'KeyB' && !document.querySelector('dialog[open]:not(#results)')) {
    if (!e.repeat) $('music').click()
    return
  }
  if (phase === 'replay') return film.key(e)
  if (document.querySelector('dialog[open]')) {
    if ($('pauseMenu').open && !photo() && !$('guide').open && e.code === 'KeyF' && !e.repeat)
      $('photoMode').click()
    if ($('results').open && !$('board').open && e.code === 'Space' && e.target === $('again')) {
      e.preventDefault()
      if (!e.repeat) $('again').click()
    }
    return
  }
  if (phase === 'ready' && e.code === 'KeyT') return showBoard()
  if (e.code === 'Escape' && phase === 'run') {
    e.preventDefault()
    if (!e.repeat) pause()
  } else if (
    phase === 'ready' &&
    e.code === 'Space' &&
    (!e.target.closest('button,a') || e.target === $('drop'))
  ) {
    e.preventDefault()
    if (!e.repeat) $('drop').click()
  } else if (phase === 'run' && keys[e.code]) {
    if (e.code === 'Space' && e.target.closest('button,a') && !e.target.dataset.bit) return
    e.preventDefault()
    if (!e.repeat) control(e.code, keys[e.code])
  }
})
window.addEventListener('keyup', (e) => {
  if (keys[e.code]) control(e.code, 0)
})
window.addEventListener('blur', pause)
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause()
})
function pulse(el) {
  if (!reduced.matches)
    el.animate(
      [{ transform: 'scale(.88)' }, { transform: 'scale(1.08)', offset: 0.45 }, { transform: 'scale(1)' }],
      { duration: 290, easing: 'ease-out' },
    )
}
function text(id, value) {
  if ($(id).textContent !== value) $(id).textContent = value
}
function landingLabel(result) {
  if (!result.backwards) return tr(result.quality)
  return tr(result.quality) + tr(' · Baklengs') + (result.switchBonus ? ' +' + result.switchBonus + ' %' : '')
}
function breakdown(j) {
  if (!j.base) return ''
  const base = j.variety ? '(' + num(j.base) + ' + 150)' : num(j.base)
  return (
    base +
    ' × ' +
    num(j.multiplier) +
    ' × ' +
    num(j.landingFactor) +
    (j.switchBonus ? ' × ' + num(1 + j.switchBonus / 100) : '')
  )
}

function feedback(j, i) {
  if (j.quality === 'Perfekt') return '★ ' + tr('Perfekt slipp')
  const advice = coach.advice[i]
  if (!advice) return j.crash ? tr('Slipp pilene før landing') : ''
  const { ms, alternative } = advice
  const adjustment = ms < 0 ? tr('{0} ms for tidlig', '−' + -ms) : tr('{0} ms for sent', '+' + ms)
  return (alternative ? tr('Prøv {0}', trickLabel(alternative)) + ' · ' : '') + adjustment
}

function practiceLabel() {
  const { index, lastRelease } = practice
  const previous =
    lastRelease == null ? '' : ' · ' + tr('Forrige slipp') + ' ' + num(lastRelease.toFixed(2)) + ' s'
  const current = r.air ? ' · ' + num(r.flight.toFixed(2)) + ' s' : ''
  return tr('Øving') + ' · ' + tr('Hopp ') + (index + 1) + current + previous
}
function hud() {
  position()
  const i = r.results.length
  const pop = !r.air && lips[i] - r.s <= r.v * popWindow
  $('pop').classList.toggle('hot', pop || r.grabbed)
  text('actionLabel', r.air ? (r.grabbed ? '✓ ' : '') + tr('Grep') : tr('Sats'))
  const meter = practice && coach.meter(r)
  $('releaseMeter').hidden = !meter
  if (meter) {
    $('releaseMeter').style.setProperty('--offset', meter.offset * 100 + '%')
    $('releaseMeter').style.setProperty('--band', meter.width * 100 + '%')
  }
  $('practiceMark').hidden = !practice
  if (practice) text('practiceMark', practiceLabel())
  text('score', num(practice ? r.results[practice.index]?.points || 0 : r.score))
  text('combo', '×' + num(r.combo))
  const landed = r.results.at(-1)
  const recent = landed && r.tick - r.landedAt < HZ * 1.65
  $('trick').hidden = !r.air && !recent
  if (r.air) {
    const perfect = r.ready && r.grade === 'Perfekt'
    $('trick').className = perfect ? 'good perfect' : r.ready ? 'good' : ''
    text('move', trickLabel(r.trick))
    text(
      'reward',
      r.pending
        ? (perfect ? '★ ' : '') +
            num(r.ready ? r.preview : r.pending) +
            ' p · ' +
            (r.ready
              ? mask & 15
                ? tr('Slipp for landing')
                : tr('Klar for landing')
              : r.unsafe
                ? tr('Utrygg landing')
                : tr('I lufta'))
        : r.pop
          ? tr('God sats!')
          : tr('I lufta'),
    )
  } else if (recent) {
    $('trick').className = landed.crash
      ? 'miss'
      : landed.quality === 'Perfekt'
        ? 'good perfect'
        : landed.points
          ? 'good'
          : ''
    text('move', landingLabel(landed))
    text(
      'reward',
      landed.crash
        ? tr('Treff grønt før landing')
        : landed.points
          ? '+' +
            num(landed.points) +
            ' p' +
            (landed.quality === 'Perfekt' ? ' · ★ +25 %' : '') +
            (landed.variety ? tr(' · Variasjon') : '')
          : tr('Prøv en salto!'),
    )
  }
  if (!practice && ticket?.error && r.tick < HZ * 2.5 && !r.air) {
    text('hint', tr('Øvingsrunde uten lagring · ') + ticket.error)
    return
  }
  let hint = ''
  if (recent) {
    if (landed.quality !== 'Perfekt' && coach.advice[i - 1]) hint = feedback(landed, i - 1)
    else if (meets(card.line[i - 1], landed)) hint = '✓ ' + tr(card.line[i - 1])
  } else if (r.air) {
    if (!r.pending) hint = tr('Hold en pil for å rotere')
  } else if (i < lips.length) hint = tr('Hopp ') + (i + 1) + ' · ' + tr(card.line[i])
  text('hint', hint)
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
function finish() {
  change('result')
  const run = r
  const best = personalBest()
  if (r.score > best) {
    storage.setItem('park-best-' + playerKey(name), String(r.score))
    showBest()
  }
  $('verdict').textContent =
    r.score > best
      ? tr('Ny personlig rekord')
      : r.results.every((j) => j.points)
        ? tr('Full serie!')
        : tr('Triksparken')
  habitUi.show(r.score, r.score > best)
  $('total').textContent = num(r.score) + ' p'
  card = refreshCard(playerKey(name), day, r.results)
  // Highlight one useful retry while leaving all three attempts available.
  const difficulty = (j, i) => (j.crash ? 8 : !j.points ? 4 : 0) + (!card.marks[i] ? 2 : 0) - j.landingFactor
  const retry = r.results.reduce((a, j, i) => (difficulty(j, i) > difficulty(r.results[a], a) ? i : a), 0)
  $('jumps').replaceChildren(
    ...r.results.map((j, i) => {
      const item = row(
        trickLabel(j.label),
        [j.label !== j.quality && landingLabel(j), j.grabbed && tr('Grep'), j.variety && tr('Variasjon')]
          .filter(Boolean)
          .join(' · '),
        j.points,
      )
      for (const content of [breakdown(j), j.quality === 'Perfekt' ? '' : feedback(j, i)]) {
        if (!content) continue
        const detail = document.createElement('i')
        detail.textContent = content
        item.querySelector('span').append(detail)
      }
      const brief = document.createElement('i')
      brief.textContent = (card.marks[i] ? '✓ ' : '○ ') + tr(card.line[i])
      if (card.marks[i]) brief.className = 'stamped'
      item.querySelector('span').append(brief)
      const button = document.createElement('button')
      if (i === retry && difficulty(j, i) > -1.25) {
        button.className = 'suggested'
        button.title = tr('Øv på hopp {0} igjen', i + 1)
      }
      button.textContent = tr('Øv')
      button.ariaLabel = tr('Øv på hopp {0}', i + 1)
      button.onclick = () => startPractice(run, i)
      item.append(button)
      return item
    }),
  )
  $('status').textContent = tr('Lagrer på topplisten …')
  $('results').showModal()
  $('again').focus({ preventScroll: true })
  $('results').scrollTop = 0
  if (!reduced.matches) {
    const start = performance.now()
    function count(now) {
      if (run !== r) return
      const u = Math.min(1, Math.max(0, (now - start) / 740))
      text('total', num(Math.round(run.score * (1 - (1 - u) ** 3))) + ' p')
      if (u < 1) requestAnimationFrame(count)
    }
    requestAnimationFrame(count)
    Array.from($('jumps').children).forEach((li, i) =>
      li.animate(
        [
          { opacity: 0, transform: 'translateY(8px)' },
          { opacity: 1, transform: 'none' },
        ],
        { delay: i * 110, duration: 280, fill: 'backwards' },
      ),
    )
  }
  const status = (message) => {
    if (r === run || practice?.run === run) $('status').textContent = message
  }
  saveRun(ticket, inputs, r, status).then(status)
}

function startPractice(run, index) {
  $('results').close()
  $('practiceResult').close()
  audio.unlock()
  const previous = practice
  coach = releaseCoach()
  practice = practiceJump(run, inputs, index)
  if (previous) practice.lastRelease = previous.release
  r = practice.frame
  stepper.acc = 0
  markers.forEach((m, i) => {
    if (i >= index) m.setAttribute('fill', '#102843')
  })
  change('run')
  hud()
}
function finishPractice() {
  const { index } = practice
  const landing = r.results[index]
  change('pause')
  text('practiceTitle', tr('Hopp ') + (index + 1) + ' · ' + num(landing.points) + ' p')
  const grade = landing.label === landing.quality ? '' : ' · ' + landingLabel(landing)
  text(
    'practiceGrade',
    trickLabel(landing.label) +
      grade +
      ' · ' +
      (meets(card.line[index], landing) ? '✓ ' : '○ ') +
      tr(card.line[index]),
  )
  text(
    'practiceTiming',
    feedback(landing, index) || (landing.points ? tr('Øv på timingen') : tr('Hold en pil for å rotere')),
  )
  text('practiceMath', breakdown(landing))
  $('practiceResult').showModal()
  $('practiceAgain').focus()
}
function returnToResults() {
  const { run, index } = practice
  r = run
  practice = null
  markers.forEach((m, i) => m.setAttribute('fill', r.results[i].points ? '#62edaf' : '#ff7152'))
  position()
  change('result')
  text('total', num(r.score) + ' p')
  $('results').showModal()
  $('jumps').children[index].querySelector('button').focus()
}
$('practiceAgain').onclick = () => startPractice(practice.run, practice.index)
$('practiceBack').onclick = () => $('practiceResult').close()
$('practiceResult').onclose = () => {
  if (phase === 'pause' && practice && !$('pauseMenu').open) returnToResults()
}
const film = player(audio, reduced, () => {
  if (phase !== 'replay') return
  change('result')
  $('results').showModal()
  $('again').focus({ preventScroll: true })
  $('results').scrollTop = 0
})
function watch(highlights) {
  if (phase !== 'result') return
  $('results').close()
  change('replay')
  film.start(r, inputs, highlights, draw)
}
$('highlights').onclick = () => watch(true)
$('replay').onclick = () => watch(false)
$('results').onclose = () => {
  if (phase === 'result' && !$('results').open) ready()
}
$('again').onclick = () => {
  $('results').close()
  ready()
  begin()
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
  if (location.hash === '#toppliste') history.replaceState(null, '', location.pathname + location.search)
}
if (location.hash === '#toppliste') showBoard()

function loop(now) {
  requestAnimationFrame(loop)
  if (document.hidden || hold) return
  if (phase === 'replay') return film.advance(now)
  if (phase === 'pause' && dirty) {
    dirty = false
    return drawStill()
  }
  if (phase === 'run') {
    stepper.add(Math.max(0, Math.min(0.25, (now - last) / 1000)) * HZ)
    last = now
    while (stepper.due() && !r.done) {
      const current = mask | (popped ? 16 : 0)
      popped = false
      if (practice && r.air && r.lastMask & 15 && !(current & 15)) practice.release = r.flight
      if (!practice && previousMask !== current) inputs.push([r.tick, current])
      previousMask = current
      const before = r.results.length
      coach.beforeStep(r, current, practice)
      pose.before(r)
      step(r, current)
      if (before !== r.results.length) {
        coach.finish(r)
        markers[before].setAttribute('fill', r.results[before].points ? '#62edaf' : '#ff7152')
        pulse($('score'))
        pulse($('move'))
      }
      stepper.consume()
    }
    hud()
    if (practice) {
      if (r.done || (r.results.length > practice.index && r.tick - r.landedAt > HZ * 0.65))
        return finishPractice()
    } else if (r.done) return finish()
    audio.update(r, phase)
  } else if (
    phase === 'ready' &&
    !reduced.matches &&
    !document.querySelector('dialog[open]') &&
    now - last > 40
  )
    last = now
  else return
  draw(phase === 'run' ? pose.sample(r, stepper.alpha) : r, now / 1000, phase)
}
async function load() {
  try {
    const { makeView } = await import('./view.js')
    draw = await makeView($('view'), snow)
    if (new URLSearchParams(location.search).get('prewarm') !== '0') await draw.prewarm(warmDraws())
    draw(r, 0, phase)
    installParkDebug()
    window.addEventListener('resize', drawStill)
    $('drop').querySelector('span').textContent = tr('Slipp hopperen')
    $('drop').disabled = false
    requestAnimationFrame(loop)
  } catch (e) {
    console.error(e)
    $('drop').querySelector('span').textContent = tr('Last inn på nytt')
    $('drop').disabled = false
    $('drop').onclick = () => location.reload()
  }
}
// A hands-off run through every kicker to the finish, drawn behind the
// loading state so spray, landings and the result compile before play.
function warmDraws() {
  const run = createRun()
  const draws = [() => draw(createRun(), 0, 'ready')]
  for (const goal of [...lips.flatMap((lip) => [lip - 7, lip - 1, lip + 4]), length - 8, Infinity])
    draws.push(() => {
      while (!run.done && run.s < goal && run.tick < HZ * 40) step(run, 0)
      draw(run, run.tick / HZ, run.done ? 'result' : 'run')
    })
  return draws
}
const parkScenes = ['ready', 'approach', 'lip', 'air', 'finish']
function setParkScene(name) {
  if (!parkScenes.includes(name)) throw Error(name)
  if (name === 'ready') {
    ready()
    return { state: name }
  }
  ticket = { error: 'debug' }
  inputs = []
  coach = releaseCoach()
  stepper.acc = previousMask = 0
  r = createRun()
  change('run')
  const goal = { approach: lips[0] - 7, lip: lips[0] - 1, air: lips[0] + 4, finish: length - 8 }[name]
  while (!r.done && r.s < goal && r.tick < HZ * 40) step(r, 0)
  draw(r, r.tick / HZ, phase)
  hud()
  return { state: name, s: r.s, air: r.air }
}
function installParkDebug() {
  installGameDebug({
    mode: 'park',
    ready: () => typeof draw === 'function',
    state: () => ({
      ...snapshotRun(r),
      playMode: phase,
      hold,
      weather: resolveWeatherName(location.search, storage.getItem('light')),
      tier: $('view').dataset.graphicsTier,
    }),
    camera: () => ({ follow: null, shot: phase, available: false }),
    canvas: () => $('view'),
    scenes: parkScenes,
    setScene: setParkScene,
    setPaused: (held) => {
      hold = held
    },
  })
}
load()
