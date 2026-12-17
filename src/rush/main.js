import { decimal, t, translatePage } from '../i18n.js'
import rushWords from './en.json' with { type: 'json' }
import { lobbyPreview, showActivity, activityPreview } from './lobby.js'
import '../email-verify.css'
import { confirmEmail, rushProfile } from '../email-verify.js'
import '../drop.css'
import { profileRequest, initialWardrobe } from '../profile-api.js'
import { currentProfile, cacheProfile, forgetProfile } from '../rewards.js'
import { storage } from '../storage.js'
import { playableWardrobe } from '../wardrobe-play.js'
import { wardrobeKey } from '../wardrobe.js'
import { nickname } from '../nickname.js'
import { mountainName, dailySeed } from '../freeride.js'
import { createCourse } from './course.js'
import { createRace, stepRace } from './race.js'
import { connect, between } from './client.js'
import { createHighlights } from './highlights.js'
import { createSound } from './sound.js'
import { createMap } from './map.js'
import { createPodium } from './podium.js'
import { loadWorkshop, ridersReady } from './riders.js'
import { makeView } from './view.js'
import { bindControls } from './controls.js'
import { bindSplit } from './split.js'
import { dropFrame } from '../drop.js'

translatePage(document, rushWords)
const $ = (id) => document.getElementById(id)
const sound = createSound()
const highlights = createHighlights()
const colors = ['#ed3019', '#1260ea', '#008363', '#f79d00', '#9e3cdb', '#14253b']
const params = new URLSearchParams(location.search)
const invited = params.get('rom')?.toUpperCase()
const useWardrobe = Boolean(storage.getItem(wardrobeKey))
let color = useWardrobe ? playableWardrobe().color : storage.getItem('rush-color') || colors[0]
let muted = storage.getItem('sound') === 'off'
let previewId, split, state, previous, link, myId, focus, view, course, preview, training
let received = 0,
  last = 0,
  remaining = 0,
  resultStart = 0,
  clips = [],
  replay,
  saving = false,
  toastTimer,
  rosterKey = ''
const map = createMap($('atlas'), (id) => {
  if (!watching()) {
    toast(t('Du kan følge andre etter din egen målgang.'))
    return
  }
  focus = id
  showMap(false)
})
const podium = createPodium($('podium'), {
  vote: (seed) => link.send({ type: 'vote', seed }),
  replay: (clip) => play(clip),
  save,
  ready,
})
const controls = bindControls(
  input,
  () => !!(training || (state?.phase === 'race' && !watching())) && !$('settings').open,
)
const me = () => state?.players.find((p) => p.id === myId)
const racer = () => state?.riders.find((r) => r.id === myId)
function watching() {
  return !racer() || racer().dnf || racer().finish != null
}
function toast(message, delay = 2200) {
  clearTimeout(toastTimer)
  $('toast').hidden = !message
  $('toast').textContent = message
  if (delay) toastTimer = setTimeout(() => ($('toast').hidden = true), delay)
}
function makeCourse(seed) {
  if (seed !== course?.seed) {
    course = createCourse(seed)
    view.setCourse(course)
  }
}
function lineup() {
  const players = state?.phase === 'countdown'
    ? state.players.filter(p => p.ready && p.connected)
    : state?.players ?? [{ id: 'preview', name: 'Du', start: 0, color }]
  preview = { ...state, players, riders: createRace(course, players).riders, slides: [], time: 0 }
}
function showMap(open) {
  $('atlas').hidden = !open
  $('showMap').setAttribute('aria-expanded', open)
  $('showMap').setAttribute('aria-label', open ? t('Lukk kart') : t('Vis kart'))
  if (open) map.update(course, state, focus)
}
function mode(name) {
  document.body.dataset.view = name
  const racing = name === 'race'
  $('gate').hidden = !['entry', 'lobby'].includes(name)
  $('join').hidden = name !== 'entry'
  $('intro').hidden = $('gate').hidden
  camera.reset()
  refreshActivity()
  $('lobby').hidden = name !== 'lobby'
  $('menu').hidden = name === 'entry'
  $('count').hidden = true
  $('joinNow').hidden = true
  $('hud').hidden = $('showMap').hidden = !racing
  $('endPractice').hidden = !training
  $('controls').hidden = !training && watching()
  $('podium').hidden = name !== 'results'
  showMap(false)
}
function showLobby() {
  const players = state.players
  const key = state.seed + '/' + state.round + '/' + state.hostId + JSON.stringify(players)
  if (rosterKey !== key) {
    lineup()
    rosterKey = key
    const host = players.find(p => p.id === state.hostId)
    const here = players.filter(p => p.connected)
    const count = here.filter(p => p.ready).length
    $('roomCount').textContent = here.length + ' / 12'
    $('mountain').textContent =
      (state.daily ? t('Dagens fjord · ') : '') + mountainName(state.seed) + t(' · Løp ') + state.round
    if (!here.some(p => p.id === previewId)) previewId = myId
    const selected = $('roster').contains(document.activeElement) ? document.activeElement.dataset.id : null
    $('roster').replaceChildren(
      ...players.map((p) => {
        const item = document.createElement('button'),
          status = document.createElement('span')
        item.style.setProperty('--dye', p.color)
        item.dataset.id = p.id
        item.disabled = !p.connected
        item.title = t('Vis {0} i gondolen', p.name)
        item.setAttribute('aria-pressed', previewId === p.id)
        item.onclick = () => {
          previewId = p.id
          for (const row of $('roster').children) row.setAttribute('aria-pressed', row === item)
          camera.reset()
        }
        const label = document.createElement('strong')
        label.textContent = p.name + (p.id === myId ? t(' (du)') : '')
        if (p.streak) label.className = 'champion'
        item.append(label)
        if (p === host) {
          const badge = document.createElement('b')
          badge.textContent = t('Vert')
          item.append(badge)
        }
        item.dataset.ready = p.connected && p.ready
        status.textContent = p.connected ? (p.ready ? t('Klar') : t('Venter')) : t('Frakoblet')
        item.append(status)
        return item
      }),
    )
    if (selected) Array.from($('roster').children).find(el => el.dataset.id === selected)?.focus({ preventScroll: true })
    const canStart = host?.id === myId && me()?.ready
    $('ready').disabled = canStart && count < 2
    $('ready').textContent = canStart ? t('Start løpet') : me()?.ready ? t('Ikke klar likevel') : t('Jeg er klar')
    $('status').textContent = !host
      ? t('Nedtellingen starter når to er klare.')
      : host.id !== myId
        ? t('{0} starter løpet når minst to er klare.', host.name)
        : !me().ready ? t('Gjør deg klar for å starte løpet.')
        : count < 2 ? t('Venter på en motspiller …') : t('Du er vert. Start når dere er klare.')
  }
}
function input(action) {
  if (training) training.input = { ...action, jump: action.jump || training.input.jump }
  else if (state?.phase === 'race' && !watching()) link.send({ type: 'input', ...action })
}
function ready(value) {
  link?.send({ type: 'ready', ready: value, start: Number($('start').value) })
}
function practice(on) {
  training = on ? { race: createRace(course, [me()]), input: controls.read(), elapsed: -3 } : null
  controls.reset()
  mode(on ? 'race' : 'lobby')
  if (on) ready(false)
  else {
    if (state.daily) ready(true)
    showLobby()
  }
}
function play(clip) {
  if (saving) return
  remaining = 0
  replay = clip ? { clip, at: performance.now() } : null
  $('replay').hidden = !clip
  if (clip) $('replay').textContent = clip.title + t(' · Lukk ×')
}
async function save(clip) {
  if (saving) return
  // Recording runs in real time on the gameplay canvas. Never borrow
  // it from the next heat, even if the last room packet is stale.
  const left = state.remaining - (performance.now() - received) / 1000
  if (state.phase !== 'results' || left < clip.duration + 0.5) {
    toast(t('For kort tid til å lagre filmen før neste løp.'))
    return
  }
  play(null)
  saving = true
  toast(t('Lagrer filmen …'), 0)
  try {
    await highlights.save($('view'), (s) => view.draw(s, clip.focusId, 'results', clip), clip)
    toast(t('Filmen er klar'))
  } catch (err) {
    if (err.name !== 'AbortError') toast(err.message)
    else if (state)
      toast(
        state.phase === 'results' ? t('Lagringen ble avbrutt.') : t('Nytt løp startet. Filmen ble ikke lagret.'),
      )
  } finally {
    saving = false
  }
}

function update(next) {
  const changed = next.phase !== state?.phase || next.round !== state?.round
  // A reduced-motion lobby needs one repaint when a rival's model finishes loading.
  if (next.looks && next.looks !== state?.looks && Object.keys(next.looks).length)
    loadWorkshop().then(invalidateEntry).catch(() => {})
  previous = state
  state = next
  received = performance.now()
  makeCourse(state.seed)
  if (training && training.race.course !== course) practice(false)
  if (changed) {
    training = null
    focus = previewId = myId
    controls.reset()
    mode(state.phase)
    $('settings').close()
    if (state.phase !== 'results') {
      if (saving) highlights.dispose()
      play(null)
    }
    if (state.phase === 'countdown' || state.phase === 'lobby') lineup()
    if (state.phase === 'race' && watching()) {
      focus = state.riders[0]?.id
      toast(t('Du ser på dette løpet. Bli med i neste!'), 3500)
      showMap(true)
    }
    if (state.phase === 'results') {
      clips = highlights.pick(state)
      resultStart = received
      remaining = state.remaining
    }
  }
  if (state.phase === 'lobby') {
    showLobby()
    if (training) {
      if (previous && state.players.length > previous.players.length)
        toast(t('En ny løper venter i rommet!'), 3500)
      return
    }
  }
  if (state.phase === 'countdown') {
    $('joinNow').hidden = me()?.ready
    if (
      previous?.players.length !== state.players.length ||
      previous?.players.some((p, i) => p.ready !== state.players[i]?.ready || p.connected !== state.players[i]?.connected)
    )
      lineup()
  } else $('joinNow').hidden = true
  if (state.phase === 'race') {
    highlights.record(state)
    if (!state.riders.some((p) => p.id === focus && !p.dnf)) focus = state.riders.find((p) => !p.dnf)?.id
    map.update(course, state, focus)
    $('controls').hidden = watching()
    hud(state, focus)
  }
  if (state.phase === 'results') podium.update(state, myId, clips)
  sound.update(state, focus, course)
}

function rival(id, r, other) {
  const row = $(id)
  row.hidden = !other || r.finish != null
  if (row.hidden) return
  const distance = Math.abs(r.s - other.s)
  row.firstElementChild.textContent = other.name
  row.lastElementChild.textContent =
    other.finish != null
      ? t('I mål')
      : (id === 'ahead' ? '↑ ' : '↓ ') + distance.toFixed(1).replace('.', decimal) + ' m'
}

function raceCue(frame, r, rim, leading, watchingOther) {
  if (r.finish != null) {
    if (watchingOther) return t('I mål')
    return !training && leading ? t('Først i fjorden!') : t('I fjorden!')
  }
  if (r.skim) return t('På vannski!')
  if (r.s >= course.length) return r.s < rim && r.air < 0.06 ? t('På fjordisen!') : t('Mot vannet!')
  if (r.fall) return t('På beina om ') + Math.ceil(r.fall) + ' s'
  const slide = frame.slides.some((q) => Math.abs(q.x - r.x) < q.r + 4 && r.s - q.s < 16 && q.s - r.s < 3)
  if (slide) return t('Skred!')
  if (r.draft) return t('Dragsug')
  if (r.air > 1) return t('I lufta · ') + r.air.toFixed(1).replace('.', decimal) + ' m'
  if (frame.remaining < 20) return Math.ceil(frame.remaining) + t(' s igjen')
  if (r.s > course.length - 70) return t('Sikt mot åpent vann!')
  return ''
}

function hud(frame, id) {
  const r = frame.riders.find((p) => p.id === id)
  if (!r) return
  const order = frame.riders
    .filter((p) => !p.dnf)
    .sort((a, b) => (a.finish ?? Infinity) - (b.finish ?? Infinity) || b.s - a.s)
  const pos = order.indexOf(r)
  const watchingOther = id !== myId
  $('place').textContent = training ? t('Øving') : watchingOther ? r.name : pos + 1 + ' / ' + order.length
  const streak = !training && frame.players.find((p) => p.id === id)?.streak
  $('place').classList.toggle('champion', !!streak)
  $('gap').textContent =
    r.finish != null
      ? (r.finish / 1000).toFixed(3).replace('.', decimal) + ' s'
      : streak
        ? streak === 1
          ? t('Regjerende mester')
          : streak + t(' seire på rad')
        : ''
  rival('ahead', r, order[pos - 1])
  rival('behind', r, order[pos + 1])
  $('bonus').hidden = !r.closeBonus || !!r.fall || r.finish != null
  if (!$('bonus').hidden) $('bonus').textContent = t('Hårfint! +') + r.closeBonus.points + t(' stilpoeng')
  $('km').textContent = r.finish != null ? '0' : Math.round(Math.hypot(r.v, r.vx, r.vy) * 3.6)
  const rim = course.iceEdge(r.x)
  $('left').textContent =
    r.finish != null
      ? t('I mål')
      : r.s >= course.length
        ? r.s < rim
          ? Math.ceil(rim - r.s) + t(' m til iskanten')
          : r.skim
            ? Math.floor(r.s - r.skim) + t(' m på vannet')
            : t('Over vannet')
        : Math.ceil(course.length - r.s) + t(' m til fjorden')
  $('progress').firstElementChild.style.width =
    (r.finish != null ? 100 : Math.min(99, (100 * r.s) / (course.length + 36))) + '%'
  $('cue').textContent = raceCue(frame, r, rim, pos === 0, watchingOther)
}

const reduced = matchMedia('(prefers-reduced-motion: reduce)')
function launchFrame(frame, phase, left) {
  const count = $('count')
  const waiting = phase === 'countdown'
  if (!waiting && (phase !== 'race' || frame.time >= 0.7)) {
    if (!count.hidden) count.hidden = true
    return frame
  }
  // Interpolate server packets up to the start signal. Only the race phase
  // can show Kjør, so a delayed packet can never give an early start.
  const launch = dropFrame(waiting ? 3 - Math.max(0.001, left) : 3, 3, reduced.matches)
  if (count.textContent !== t(launch.label)) {
    const value = document.createElement('span')
    value.textContent = t(launch.label)
    count.replaceChildren(value)
    count.dataset.go = String(!waiting)
  }
  count.hidden = !launch.label
  return waiting ? { ...frame, launch } : frame
}

const camera = lobbyPreview($('view'), invalidateEntry)
const refreshActivity = activityPreview()
reduced.addEventListener('change', invalidateEntry)
let drawnEntry
function invalidateEntry() { drawnEntry = null }
window.addEventListener('resize', invalidateEntry)
document.addEventListener('visibilitychange', invalidateEntry)
$('view').addEventListener('webglcontextrestored', invalidateEntry)
function draw(now) {
  requestAnimationFrame(draw)
  const dt = Math.min(0.12, (now - last) / 1000)
  last = now
  if (saving || document.hidden) return
  if (split.active) return split.draw(dt)
  if (!training && (!state || state.phase === 'lobby')) {
    const shot = camera.sample(now, reduced.matches, drawnEntry === preview)
    if (!shot) return
    drawnEntry = preview
    view.draw({ ...preview, ...shot }, previewId ?? myId, state?.phase ?? 'entry')
    return
  }
  drawnEntry = null
  const elapsed = (now - received) / 1000
  let frame = preview,
    active = focus,
    phase = state?.phase ?? 'entry'
  if (training) {
    training.elapsed += dt
    const waiting = training.elapsed < 0
    if (waiting) training.input.jump = false
    const inputs = new Map([[myId, training.input]])
    while (training.elapsed >= 1 / 60) {
      stepRace(training.race, inputs)
      training.input.jump = false
      training.elapsed -= 1 / 60
    }
    phase = waiting ? 'countdown' : 'race'
    const remaining = waiting ? -training.elapsed : 120 - training.race.time
    frame = launchFrame({ ...state, ...training.race, phase, remaining }, phase, remaining)
    hud(frame, myId)
    sound.update(frame, myId, course)
    map.update(course, frame, myId)
    const end = frame.riders[0].finish
    if (frame.time > 120 || (end != null && frame.time > end / 1000 + 3)) practice(false)
  } else if (phase === 'race') {
    frame = between(previous, state, elapsed)
    // Give immediate steering feedback while authoritative positions arrive.
    const r = frame.riders.find((p) => p.id === myId)
    if (r && !r.fall && r.finish == null && frame !== state) r.lean += 0.36 * (controls.read().steer - r.lean)
  } else if (phase === 'results') {
    const since = (now - resultStart) / 1000
    frame = { ...state, time: state.time + since }
    if (active == null || !frame.riders.some((r) => r.id === active && !r.dnf))
      active = frame.riders.find((r) => !r.dnf)?.id
    if (remaining > 10 && since > 1.8 && clips.length) {
      remaining = 0
      if (!replay && !matchMedia('(prefers-reduced-motion: reduce)').matches) play(clips[0])
    }
    if (replay) {
      const position = (now - replay.at) / 1000
      if (position > replay.clip.duration) play(null)
      else {
        active = replay.clip.focusId
        frame = highlights.frame(replay.clip, position)
      }
    }
  }
  if (!training && (phase === 'countdown' || phase === 'race'))
    frame = launchFrame(frame, phase, state.remaining - elapsed)
  view.draw(frame, active, phase, replay?.clip, phase === 'results')
}
function muteUI() {
  $('mute')
    .querySelector('use')
    .setAttribute('href', muted ? '#off' : '#on')
  $('mute').setAttribute('aria-label', muted ? t('Slå på lyd') : t('Slå av lyd'))
}
function formDisabled(value) {
  for (const el of $('join').elements) el.disabled = value
}
let registerRoom
function profileHint() {
  const profile = currentProfile()
  $('profileHint').textContent = profile
    ? ''
    : t('Fjordrush krever en profil med bekreftet e-post. På delt skjerm kan spiller 2 være gjest.')
  $('nick').readOnly = !!profile
  if (profile) $('nick').value = profile.name
  $('rushRegister').hidden = true
}
function offerRegistration(room) {
  registerRoom = room
  $('profileHint').textContent = t('Opprett en gratis profil med bekreftet e-post. Har du en spillerkode, kan du hente profilen i hovedmenyen.')
  $('rushRegister').hidden = false
  $('rushRegister').focus()
}
async function enter(room, register = false) {
  const name = nickname($('nick').value)
  if (!name) {
    $('message').textContent = t('Velg et navn på 1–16 tegn med minst én bokstav eller ett tall.')
    $('nick').focus()
    return
  }
  if (room !== 'public' && room !== 'new' && room !== 'split' && !/^[A-Z0-9]{6}$/.test(room)) {
    $('message').textContent = t('Skriv inn romkoden på seks tegn.')
    $('code').focus()
    return
  }
  profileHint()
  if (!register && !currentProfile()) return offerRegistration(room)
  if (!currentProfile()) storage.setItem('nick', name)
  storage.setItem('rush-color', color)
  sound.unlock()
  formDisabled(true)
  $('message').textContent = ''
  try {
    const profile = register
      ? await confirmEmail('register', { name, wardrobe: initialWardrobe() })
      : await rushProfile()
    if (!profile) {
      formDisabled(false)
      if (register) offerRegistration(room)
      return
    }
    cacheProfile(profile)
    profileHint()
    if (room === 'split') {
      formDisabled(false)
      split.setup(profile)
      return
    }
  } catch (err) {
    formDisabled(false)
    if (err.status === 404) {
      forgetProfile()
      profileHint()
      offerRegistration(room)
    }
    $('message').textContent = err.status ? t(err.message) : t('Kunne ikke bekrefte profilen.')
    return
  }
  $('message').textContent = t('Kobler til …')
  link = connect(
    { type: 'join', name, color, room, start: 0 },
    {
      activity: showActivity,
      async authorize(challenge) {
        try {
          const { model, outfit } = playableWardrobe()
          return await profileRequest('rush', { challenge, look: { model, outfit } })
        } catch (err) {
          if (err.status === 404) throw Error('Fjordrush krever spillerprofil.')
          throw Error(err.status ? t(err.message) : 'Kunne ikke bekrefte profilen. Prøv på nytt.')
        }
      },
      retry: () => toast(t('Prøver å koble til igjen …'), 0),
      welcome(m) {
        myId = m.id
        $('roomId').textContent = m.room
        history.replaceState(null, '', '?rom=' + m.room)
        toast('')
        if (state?.phase === 'race') input(controls.read())
      },
      update,
      error(message) {
        state = previous = training = focus = previewId = myId = null
        rosterKey = ''
        highlights.dispose()
        sound.update({ phase: 'entry', riders: [], round: 0, time: 0 }, null)
        play(null)
        formDisabled(false)
        mode('entry')
        lineup()
        $('settings').close()
        $('message').textContent = t(message)
        if (message === 'Fjordrush krever spillerprofil.') {
          forgetProfile()
          profileHint()
          offerRegistration(room)
        }
        toast('')
      },
    },
  )
}
async function copy() {
  try {
    await navigator.clipboard.writeText(location.href)
    toast(t('Romlenken er kopiert'))
  } catch {
    prompt(t('Kopier romlenken'), location.href)
  }
}
function setup() {
  split = bindSplit({
    view, sound, mode, raceCue, launchFrame, getCourse: () => course, getColor: () => color,
  })
  $('nick').value = currentProfile()?.name || nickname(storage.getItem('nick'))
  $('rushRegister').onclick = () => enter(registerRoom, true)
  if (invited) $('code').value = invited.slice(0, 6)
  const labels = [t('Rød'), t('Blå'), t('Grønn'), t('Oransje'), t('Lilla'), t('Marineblå')]
  if (useWardrobe) {
    // Keep six usable targets on phones. Replace the nearest preset.
    const channel = (hex, i) => parseInt(hex.slice(i, i + 2), 16)
    const distances = colors.map((c) =>
      Math.hypot(...[1, 3, 5].map((i) => channel(c, i) - channel(color, i))),
    )
    const nearest = distances.indexOf(Math.min(...distances))
    colors[nearest] = color
    labels[nearest] = t('Skistua')
  }
  colors.forEach((c, i) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.setAttribute('aria-label', labels[i])
    b.setAttribute('aria-pressed', color === c)
    b.style.setProperty('--dye', c)
    $('colors').append(b)
    b.onclick = () => {
      camera.reset()
      color = c
      for (const option of $('colors').children) option.setAttribute('aria-pressed', option === b)
      lineup()
    }
  })
  $('nick').oninput = () => { $('message').textContent = '' }
  $('code').oninput = () => {
    profileHint()
    const code = $('code').value.trim().toUpperCase()
    $('public').querySelector('span').textContent = code ? t('Bli med i rommet') : t('Dagens fjord · Åpent løp')
    $('enter').hidden = !code
    $('title').textContent = code ? t('Rom ') + code : t('Bli med i bakken')
    $('message').textContent = ''
  }
  $('code').oninput()
  $('join').onsubmit = (e) => {
    e.preventDefault()
    enter($('code').value.trim().toUpperCase() || 'public')
  }
  $('private').onclick = () => enter('new')
  $('split').onclick = () => enter('split')
  $('enter').onclick = () => {
    if ($('code').value) {
      $('code').value = ''
      $('code').oninput()
      history.replaceState(null, '', location.pathname)
    }
    $('code').focus()
  }
  $('joinNow').onclick = () => ready(true)
  $('ready').onclick = () => {
    if (state.hostId === myId && me().ready) link.send({ type: 'start' })
    else ready(!me().ready)
  }
  $('start').oninput = () => {
    previewId = myId
    camera.reset()
    ready(me().ready)
  }
  $('practice').onclick = () => practice(true)
  $('endPractice').onclick = () => practice(false)
  $('invite').onclick = copy
  $('copyRoom').onclick = () => {
    $('settings').close()
    copy()
  }
  $('showMap').onclick = () => showMap($('atlas').hidden)
  $('mute').onclick = () => {
    muted = !muted
    sound.mute(muted)
    muteUI()
  }
  muteUI()
  $('menu').onclick = () => {
    controls.reset()
    split.pause()
    $('settings').showModal()
  }
  function filmUI() {
    $('film').setAttribute('aria-pressed', view.film)
    $('film').textContent = t('Filmatisk farge · ') + (view.film ? t('På') : t('Av'))
  }
  filmUI()
  $('film').onclick = () => {
    view.film = !view.film
    storage.setItem('rush-film', view.film ? 'on' : 'off')
    filmUI()
  }
  $('resume').onclick = () => $('settings').close()
  $('leave').onclick = () => {
    link?.stop()
    location.replace('/fjordrush.html')
  }
  $('replay').onclick = () => play(null)
  window.addEventListener('keydown', (e) => {
    if ((!state && !split.active) || e.repeat || $('settings').open) return
    if (e.code === 'Escape') {
      e.preventDefault()
      if (!$('atlas').hidden) showMap(false)
      else if (replay) play(null)
      else $('menu').click()
    }
    if (e.code === 'KeyM' && !$('showMap').hidden) $('showMap').click()
  })
  window.addEventListener('pagehide', () => {
    link?.stop()
    sound.dispose()
    highlights.dispose()
  })
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) location.reload()
  })
}
formDisabled(true)
try {
  view = makeView($('view'), $('tags'), () => myId ?? 'preview')
  makeCourse(dailySeed())
  lineup()
  await Promise.all([ridersReady, view.ready])
  setup()
  formDisabled(false)
  toast('')
  requestAnimationFrame(draw)
} catch (err) {
  console.error(err)
  toast('')
  $('message').textContent = t('Kunne ikke laste fjellet. Sjekk WebGL og prøv igjen.')
  $('retry').hidden = $('retry').disabled = false
  $('retry').onclick = () => location.reload()
}
