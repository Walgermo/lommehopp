import { bindPause } from '../pause-menu.js'
import { decimal, t, translatePage } from '../i18n.js'
import rushWords from './en.json' with { type: 'json' }
import { lobbyPreview, showActivity, activityPreview } from './lobby.js'
import '../email-verify.css'
import { confirmEmail, rushProfile, signIn } from '../email-verify.js'
import '../drop.css'
import { profileRequest, initialWardrobe } from '../profile-api.js'
import { currentProfile, cacheProfile, forgetProfile } from '../rewards.js'
import { cycleCamera, cameraLabels } from '../ski-camera.js'
import { storage } from '../storage.js'
import { playableWardrobe } from '../wardrobe-play.js'
import { wardrobeKey, saveWardrobe } from '../wardrobe.js'
import { nickname } from '../nickname.js'
import { mountainName, dailySeed } from '../freeride.js'
import { grindBonus } from './workbench.js'
import { createCourse } from './course.js'
import { METRE, KPH } from '../physics.js'
import { createRace, stepRace } from './race.js'
import { connect, createPlayback, createPrediction, netDebug, takeSeat } from './client.js'
import { localMotion } from './local-motion.js'
import { fixedStep } from '../core/fixed-step.js'
import { createHighlights, withReel, shotAt } from './highlights.js'
import { rememberReel, recallReel, downloadFilm } from './reel.js'
import { createSound } from './sound.js'
import { createMap } from './map.js'
import { createSpectator } from './spectator.js'
import { createPodium, showClips } from './podium.js'
import { loadWorkshop, ridersReady } from './riders.js'
import { makeView } from './view.js'
import { bindControls } from './controls.js'
import { createRecap } from './recap.js'
import { startTrial, trialBest, challengeLine } from './trial.js'
import { readChallenge } from './sector.js'
import { recordFinishedRun } from '../habit.js'
import { trialClock, trialResults, trialTarget } from './trial-ui.js'
import { bindSplit } from './split.js'
import { dropFrame } from '../drop.js'
import { cameraSnapshot, snapshotRun } from '../debug-api.js'
import { createShell } from '../core/shell.js'

translatePage(document, rushWords)
const $ = (id) => document.getElementById(id)
let muted = storage.getItem('sound') === 'off' || location.hash === '#fortsett-stille'
if (location.hash === '#fortsett-stille') history.replaceState(history.state, '', location.pathname + location.search)
const sound = createSound(muted)
const highlights = createHighlights()
const colors = ['#ed3019', '#1260ea', '#008363', '#f79d00', '#9e3cdb', '#14253b']
const params = new URLSearchParams(location.search)
const invited = params.get('rom')?.toUpperCase()
const useWardrobe = Boolean(storage.getItem(wardrobeKey))
let color = useWardrobe ? playableWardrobe().color : storage.getItem('rush-color') || colors[0]
bindPause('rush', () => muted, sound)
let previewId, split, state, previous, link, myId, focus, view, course, preview, training
let trial, trialAfter
let received = 0,
  resultStart = 0,
  clips = [],
  replay,
  saving = false,
  reelOwner,
  toastTimer,
  rosterKey = ''
const playback = createPlayback()
// Our own rider runs ahead on the room's simulation; rivals stay on playback.
const prediction = createPrediction({
  send: (packet) => link?.send(packet),
  // Reuse the course built during the countdown instead of a second one at GO.
  course: (seed, layout) => (course?.seed === seed && course.layout === layout ? course : createCourse(seed, layout)),
})
const netReadout = netDebug(prediction)
const director = createSpectator()
let coverage
const map = createMap($('atlas'), (id) => {
  if (trial || training || !watching()) {
    toast(t('Du kan følge andre etter din egen målgang.'))
    return
  }
  director.select(id)
  coverage = director.follow(state, myId, reduced.matches)
  focus = coverage.id
  showMap(false)
})
const podium = createPodium($('podium'), {
  rematch: (round, accept) => link.send({ type: 'rematch', round, accept }),
  vote: (seed) => link.send({ type: 'vote', seed }),
  replay: (clip) => play(clip),
  save,
  ready,
})
const controls = bindControls(
  input,
  () => !$('settings').open && ((trial && !trial.result) || training || (state?.phase === 'countdown' && me()?.ready) ||
    (state?.phase === 'race' && !watching())),
  {
    split: () => !!split?.active,
    menu: '#gate, #splitSetup, #trialBoard, #splitResults, #podium',
  },
)
const me = () => state?.players.find((p) => p.id === myId)
const racer = () => state?.riders.find((r) => r.id === myId)
function watching() {
  return !racer() || racer().dnf || racer().finish != null
}
// Keep our predicted rider through the finish splash: switching to the
// delayed playback there would show the splash twice.
const predicting = () => !!racer() && !racer().dnf
function toast(message, delay = 2200) {
  clearTimeout(toastTimer)
  $('toast').hidden = !message
  $('toast').textContent = message
  if (delay) toastTimer = setTimeout(() => ($('toast').hidden = true), delay)
}
function makeCourse(seed, layout = 2) {
  if (seed !== course?.seed || layout !== course.layout) {
    course = createCourse(seed, layout)
    view.setCourse(course)
    refreshCabin = true
    for (let i = 1; i <= 2; i++) {
      $('progress').children[i].style.left = (100 * i * course.length) / (3 * (course.length + 36)) + '%'
    }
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
  if (open) map.update(course, trial?.frame ?? training?.race ?? state, trial ? myId : focus, !trial && watching() && !training && !reduced.matches, trial)
}
function mode(name) {
  recap.close()
  document.body.dataset.view = name
  if (saving) {
    if (canFilm()) toast(t('Lagrer filmen …'), 0)
    else {
      view.setCourse(course)
      if (name !== 'race' || training) toast(t('Lagringen fortsetter etter løpet.'), 1800)
    }
  }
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
  $('controls').hidden = !trial && !training && watching()
  $('podium').hidden = name !== 'results'
  showMap(false)
}
function showLobby() {
  const players = state.players
  const timer = $('hostTimer')
  const seconds = state.hostRemaining
  timer.hidden = !(seconds > 0 && seconds <= 10)
  if (!timer.hidden) timer.textContent = t('Ny vert om {0} s', seconds)
  if (previous?.phase === 'lobby' && previous.hostId && previous.hostId !== state.hostId) {
    const host = players.find(p => p.id === state.hostId)
    if (host) toast(host.id === myId ? t('Du er ny vert!') : t('{0} er ny vert.', host.name))
  }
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
  if (trial) trial.control(action)
  else if (training) training.input = { ...action, jump: action.jump || training.input.jump }
  else if (state?.phase === 'race' && !watching()) prediction.input(action, performance.now())
}
let laneTimer
function ready(value) {
  clearTimeout(laneTimer)
  laneTimer = null
  link?.send({ type: 'ready', ready: value, start: Number($('start').value) })
}
function practice(on) {
  const clock = fixedStep(1 / 60)
  clock.reset(-3)
  training = on
    ? { race: createRace(course, [me()]), input: controls.read(), clock, motion: localMotion() }
    : null
  controls.reset()
  mode(on ? 'race' : 'lobby')
  if (on) ready(false)
  else {
    if (state.daily) ready(true)
    showLobby()
  }
}
function beginTrial(practice) {
  $('settings').close()
  sound.pause(false)
  $('trialBoard').hidden = true
  if (practice) makeCourse(practice.reference.seed)
  else if (!trial) makeCourse(dailySeed())
  document.body.classList.add('trial')
  myId = 'solo'
  const name = nickname($('nick').value) || t('Gjest')
  trial = startTrial(course, { id: myId, color, name, start: 0 }, storage, currentProfile()?.id, practice)
  trialAfter = 0
  $('practiceMark').hidden = !practice
  controls.reset()
  mode('race')
  $('copyRoom').hidden = true
  $('restartTrial').hidden = false
  $('settings').querySelector('p b').textContent = t('Temporennet er satt på pause.')
  $('leave').textContent = t('Tilbake til Fjordrush')
  sound.unlock()
  shell.retime()
}

function exitTrial() {
  $('settings').close()
  sound.pause(false)
  $('trialBoard').hidden = $('restartTrial').hidden = true
  $('copyRoom').hidden = false
  $('settings').querySelector('p b').textContent = t('Klokka fortsetter mens menyen er åpen.')
  $('leave').textContent = t('Forlat rommet')
  trial = myId = null
  $('practiceMark').hidden = true
  document.body.classList.remove('trial')
  controls.reset()
  makeCourse(dailySeed())
  lineup()
  mode('entry')
  sound.update({ phase: 'entry', riders: [], round: 0, time: 0 }, null)
  profileHint()
  $('trial').focus()
}

function drawTrial(dt) {
  if ($('settings').open || !$('trialBoard').hidden) return
  const frame = trial.frame
  if (!trial.result) {
    trial.advance(dt)
    sound.update(frame, myId, course)
    map.update(course, frame, myId, false, trial)
    hud(frame, myId)
    if (frame.phase === 'countdown') {
      $('cue').textContent = touchInput.matches ? t('Hold pilene for å styre') : t('← → Styr · Mellomrom for hopp')
    }
    if (trial.result) {
      if (!trial.practice && trial.result.splits[2] != null)
        recordFinishedRun('rush', { time: trial.result.splits[2], won: true, gold: trial.result.rank === 0 })
      showMap(false)
      $('controls').hidden = $('showMap').hidden = true
    }
  } else {
    // Let the splash play out without advancing the recorded trial clock.
    trialAfter += dt
    if (trialAfter >= (trial.result.splits[2] == null ? 0 : 1.8)) {
      $('hud').hidden = $('menu').hidden = true
      trialResults(trial, beginTrial)
      return
    }
  }
  // A sector starts in motion. Show the countdown over the actual restored
  // checkpoint without attaching the summit gondola to the skier.
  const shot = launchFrame(trial.picture(), frame.phase, frame.remaining, !!trial.practice)
  view.draw(trialAfter ? { ...shot, time: frame.time + trialAfter } : shot, myId, frame.phase)
}

function archive(shots) {
  if (!shots.length) return
  const panel = $('lastClips')
  panel.querySelector('.clips')?.remove()
  panel.append(showClips(withReel(shots), play, save))
  panel.hidden = false
  panel.open = false
}
function clipCourse(clip) {
  const { seed, layout = 1 } = (clip.parts?.[0] ?? clip).frames[0]
  return seed === course.seed && layout === course.layout ? course : createCourse(seed, layout)
}
function play(clip) {
  if (saving && clip) return toast(t('Et klipp lagres allerede.'))
  if (clip) {
    replay = { clip, at: performance.now(), course: clipCourse(clip) }
    view.setCourse(replay.course)
    $('replay').textContent = clip.title + t(' · Lukk ×')
  } else if (replay) {
    sound.review(null)
    replay = null
    view.setCourse(course)
    invalidateEntry()
  }
  document.body.classList.toggle('review', !!clip)
  $('replay').hidden = !clip
}
function canFilm() {
  return !trial && !training && !split.active && (!state || state.phase === 'results' || state.phase === 'lobby')
}
async function save(clip) {
  if (saving) return toast(t('Et klipp lagres allerede.'))
  if (!canFilm()) return
  play(null)
  saving = true
  $('filmReady').hidden = true
  toast(t('Lagrer filmen …'), 0)
  try {
    const mountain = clipCourse(clip)
    const file = await highlights.save($('view'), (frame, shot) => {
      view.setCourse(mountain)
      view.draw(frame, shot.focusId, 'results', shot)
    }, clip, canFilm)
    // Mobile share sheets need a fresh tap after the recorder finishes.
    if (reelOwner !== currentProfile()?.id) return
    if (navigator.canShare?.({ files: [file] })) {
      const actions = $('filmReady')
      actions.hidden = false
      $('shareFilm').onclick = async () => {
        try {
          await navigator.share({ files: [file], title: clip.title })
          actions.hidden = true
        } catch (err) {
          if (err.name !== 'AbortError') toast(t('Deling mislyktes. Prøv igjen.'))
        }
      }
      $('downloadFilm').onclick = () => {
        downloadFilm(file)
        actions.hidden = true
      }
    } else downloadFilm(file)
    toast(t('Filmen er klar'))
  } catch (err) {
    if (err.name !== 'AbortError') toast(err.message)
    else if (state) toast(t('Lagringen ble avbrutt.'))
  } finally {
    saving = false
    view.setCourse(course)
    invalidateEntry()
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
  if (changed) playback.reset()
  if (state.phase === 'race') playback.push(state, received)
  prediction.update(state, received, predicting() ? myId : null)
  makeCourse(state.seed, state.layout ?? 1)
  if (training && training.race.course !== course) practice(false)
  if (changed) {
    training = null
    director.select(null)
    coverage = null
    focus = previewId = myId
    // Held turns and tilt cross GO. Only a new press during racing can jump.
    if (previous?.phase === 'countdown' && state.phase === 'race' && !watching()) input(controls.read())
    else controls.reset()
    mode(state.phase)
    $('settings').close()
    play(null)
    if (state.phase === 'countdown' || state.phase === 'lobby') lineup()
    if (state.phase === 'race' && watching()) {
      focus = state.riders[0]?.id
      toast(t('Du ser på dette løpet. Bli med i neste!'), 3500)
      showMap(true)
    }
    if (state.phase === 'results') {
      const shots = highlights.pick(state)
      if (reelOwner === currentProfile()?.id) {
        rememberReel(reelOwner, shots)
        archive(shots)
      }
      clips = withReel(shots)
      resultStart = received
      if (!saving) recap.start(state, shots, myId)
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
    $('hud').hidden = $('controls').hidden = !me()?.ready
    if (
      previous?.players.length !== state.players.length ||
      previous?.players.some((p, i) => p.ready !== state.players[i]?.ready || p.connected !== state.players[i]?.connected)
    )
      lineup()
  } else $('joinNow').hidden = true
  if (state.phase === 'race') {
    highlights.record(state)
    $('controls').hidden = watching()
    return
  }
  if (state.phase === 'results') podium.update(state, myId, clips)
  sound.update(state, focus, course)
}

function presentRace(frame) {
  coverage = director.follow(frame, myId, reduced.matches)
  focus = coverage.id
  map.update(course, frame, focus, watching() && !reduced.matches)
  hud(frame, focus)
  sound.update(frame, focus, course)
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
      : (id === 'ahead' ? '↑ ' : '↓ ') + (distance * METRE).toFixed(1).replace('.', decimal) + ' m'
}

const touchInput = matchMedia('(pointer: coarse)')
function raceCue(frame, r, rim, leading, watchingOther) {
  if (r.finish != null) {
    if (watchingOther) return t('I mål')
    return !trial && !training && leading ? t('Først i fjorden!') : t('I fjorden!')
  }
  if (!watchingOther && !r.fall && (r.skim || r.s > course.length - 45)) {
    const touch = touchInput.matches
    const left = split.active && r.id === 'left'
    return t('{0} for mål · {1} for å gli', touch ? t('Senk') : left ? 'W' : '↑', touch ? t('Løft') : left ? 'S' : '↓')
  }
  if (r.skim) return t('På vannski!')
  if (r.s >= course.length) return r.s < rim && r.air < 0.06 ? t('På fjordisen!') : t('Mot vannet!')
  if (r.fall) return trial && frame.packedRecovery
    ? t('Slipp styringen · {0} s', Math.ceil(r.fall))
    : t('På beina om ') + Math.ceil(r.fall) + ' s'
  if (trial?.recovering && frame.packedRecovery) {
    const error = course.line(r.s + r.v * 0.6) - (r.x + r.vx * 0.6)
    return Math.abs(error) < 2 ? t('Gli rett frem') : error < 0 ? t('← Til sporet') : t('Til sporet →')
  }
  if (trial?.goal?.kind === 'ice' && r.s >= 860 && r.s < 950 && !r.grind)
    return trial.goal.side < 0 ? t('← Venstre råk') : t('Høyre råk →')
  const slide = frame.slides.some((q) => Math.abs(q.x - r.x) < q.r + 4 && r.s - q.s < 16 && q.s - r.s < 3)
  if (slide) return t('Skred!')
  const workshop = course.decks.find(d => d.rail && d.s > r.s && d.s - r.s < 58 && Math.abs(r.x - d.x) < 13)
  const event = r.event
  if (r.grind && r.grindCm != null) {
    const points = grindBonus(r, frame.time)
    return 'Grind · ' + r.grindCm + ' cm' + (points ? '  +' + points + ' p' : '')
  }
  if (workshop && !watchingOther)
    return workshop.x < course.line(workshop.s) ? t('← Linjal · Ostehøvel →') : t('← Ostehøvel · Linjal →')
  const fork = course.glades.find(g => r.s >= g.start - 6 && r.s < g.exit)
  if (fork && r.s < fork.entry - 29 && (!event || frame.time - event.time > 0.35)) {
    if (fork.covered) return fork.side < 0 ? t('← Trebro') : t('Trebro →')
    return fork.side < 0 ? t('← Skogssnarvei') : t('Skogssnarvei →')
  }
  if (event && frame.time >= event.time && frame.time - event.time < 0.78) {
    if (event.kind === 'fruit') return event.fruit === 'miss'
      ? t('Hårfint!') + ' +' + event.points + ' p' : t('Sneiet en klementin!')
    if (event.kind === 'glade') return t('Skogsfart!')
    if (event.kind === 'grind') return t('Grind!') + (event.points ? ' +' + event.points + ' p' : '')
    return event.kind === 'gate' ? t('Fartsboost!') : t('Dytta!')
  }
  if (frame.spill && r.s < course.picnic.s && course.picnic.s - r.s < 60 &&
      frame.time - frame.spill.at / 60 < 2.6) return t('Se opp for klementiner!')
  if (fork && Math.abs(fork.x - r.x) < 5) return ''
  const next = course.sections.find((o) => o.s > r.s)
  if (next && next.s - r.s < Math.max(40, r.v * 1.65) && Math.abs(next.x - r.x) < next.width + 10) {
    if (next.kind === 'spinner') return next.side > 0 ? t('← Hold til venstre') : t('Hold til høyre →')
    if (next.kind === 'buoys') return t('Finn åpningen!')
    return t('Gul port gir fart')
  }
  if (r.draft) return t('Dragsug')
  if (r.air > 1) return t('I lufta · ') + (r.air * METRE).toFixed(1).replace('.', decimal) + ' m'
  if (r.s > course.length - 135) return t('Sikt mellom bøyene!')
  if (!split.active && frame.remaining < 20) return Math.ceil(frame.remaining) + t(' s igjen')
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
  if (trial) trialClock(trial)
  else $('place').textContent = training ? t('Øving') : watchingOther ? r.name : pos + 1 + ' / ' + order.length
  const streak = !trial && !training && frame.players.find((p) => p.id === id)?.streak
  $('place').classList.toggle('champion', !!streak)
  if (!trial) $('gap').textContent =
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
  if (!$('bonus').hidden) $('bonus').textContent = (r.closeBonus.carve ? t('Rent skjær! +') : t('Hårfint! +')) + r.closeBonus.points + t(' stilpoeng')
  $('km').textContent = r.finish != null || frame.phase === 'countdown' ? '0' : Math.round(Math.hypot(r.v, r.vx, r.vy) * KPH)
  const rim = course.iceEdge(r.x)
  $('left').textContent =
    r.finish != null
      ? t('I mål')
      : r.s >= course.length
        ? r.s < rim
          ? Math.ceil((rim - r.s) * METRE) + t(' m til iskanten')
          : r.skim
            ? Math.floor((r.s - r.skim) * METRE) + t(' m på vannet')
            : t('Over vannet')
        : Math.ceil((course.length - r.s) * METRE) + t(' m til fjorden')
  if (trial?.practice && trial.practice.sector < 2) {
    const line = (trial.practice.sector + 1) * course.length / 3
    $('left').textContent = t('{0} m igjen', Math.max(0, Math.ceil((line - r.s) * METRE)))
  }
  $('progress').firstElementChild.style.width =
    (r.finish != null ? 100 : Math.min(99, (100 * r.s) / (course.length + 36))) + '%'
  for (let i = 1; i <= 2; i++) {
    const mark = $('progress').children[i]
    const line = i * course.length / 3
    mark.classList.toggle('passed', trial ? trial.splits[i - 1] != null : r.s >= line)
  }
  $('cue').classList.toggle('railBonus', !!grindBonus(r, frame.time))
  $('cue').textContent = raceCue(frame, r, rim, pos === 0, watchingOther)
}

const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const recap = createRecap($('recap'), reduced)
function launchFrame(frame, phase, left, rolling = false) {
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
  return waiting && !rolling ? { ...frame, launch } : frame
}

const camera = lobbyPreview($('view'), invalidateEntry)
const refreshActivity = activityPreview()
reduced.addEventListener('change', invalidateEntry)
let drawnEntry, refreshCabin = true
function invalidateEntry() { drawnEntry = null }
$('view').addEventListener('webglcontextrestored', invalidateEntry)
// The shared mode shell (src/core/shell.js) runs the frame loop. Fjordrush
// simulates on the server (and in the trial and practice clocks), so the
// whole frame is one render hook that picks what to draw.
const shell = createShell(
  {
    name: 'rush',
    load,
    fail,
    render: (alpha, dt, now) => draw(now, dt),
    resize: invalidateEntry,
    pause(why) {
      invalidateEntry()
      if (why !== 'lost') return
      controls.reset()
      split.pause()
    },
    resume: invalidateEntry,
    debug: rushDebug(),
  },
  { canvas: $('view'), maxDelta: 0.12 },
)
function draw(now, dt) {
  if (saving && canFilm()) return
  const highlight = recap.draw(now, view)
  if (highlight) {
    sound.review(highlight, course)
    return
  }
  if (replay) {
    const at = (now - replay.at) / 1000
    if (at < replay.clip.duration) {
      const shot = shotAt(replay.clip, at)
      sound.review(shot, replay.course)
      view.draw(shot.frame, shot.clip.focusId, 'results', shot.clip, state?.phase === 'results')
      return
    }
    play(null)
  }
  sound.review(null)
  if (trial) return drawTrial(dt)
  if (split.active) return split.draw(dt)
  if (!training && (!state || state.phase === 'lobby')) {
    const shot = camera.sample(now, reduced.matches, drawnEntry === preview)
    if (!shot) return
    // The WebGL backend can finish preparing the glass after its first draw.
    // Paint the same static shot once more before the reduced-motion idle.
    drawnEntry = reduced.matches && refreshCabin ? null : preview
    refreshCabin = false
    view.draw({ ...preview, ...shot }, previewId ?? myId, state?.phase ?? 'entry')
    return
  }
  drawnEntry = null
  const elapsed = (now - received) / 1000
  let frame = preview,
    active = focus,
    phase = state?.phase ?? 'entry'
  if (training) {
    const { clock, motion } = training
    clock.add(dt)
    const waiting = clock.acc < 0
    if (waiting) training.input.jump = false
    const inputs = new Map([[myId, training.input]])
    while (clock.due()) {
      motion.before(training.race)
      stepRace(training.race, inputs)
      training.input.jump = false
      clock.consume()
    }
    phase = waiting ? 'countdown' : 'race'
    const remaining = waiting ? -clock.acc : 120 - training.race.time
    frame = launchFrame(
      motion.sample({ ...state, ...training.race, phase, remaining }, clock.alpha),
      phase,
      remaining,
    )
    hud(frame, myId)
    sound.update(frame, myId, course)
    map.update(course, frame, myId)
    const end = frame.riders[0].finish
    if (frame.time > 120 || (end != null && frame.time > end / 1000 + 3)) practice(false)
  } else if (phase === 'race') {
    frame = playback.sample(now, presentRace)
    active = focus
    if (predicting()) {
      if (!watching()) prediction.keepalive(now)
      frame = prediction.apply(frame, now)
    }
    netReadout?.(now)
    const i = frame.riders.findIndex((p) => p.id === myId)
    // Against an older room only the lean pose can be previewed.
    if (i >= 0 && !watching() && !prediction.active) {
      frame.riders[i] = controls.predict(frame.riders[i], dt)
    }
  } else if (phase === 'results') {
    const since = (now - resultStart) / 1000
    frame = { ...state, time: state.time + since }
    if (active == null || !frame.riders.some((r) => r.id === active && !r.dnf))
      active = frame.riders.find((r) => !r.dnf)?.id
  }
  if (!training && (phase === 'countdown' || phase === 'race'))
    frame = launchFrame(frame, phase, state.remaining - elapsed)
  if (!training && phase === 'race' && coverage?.angle && !reduced.matches) frame = { ...frame, coverage }
  view.draw(frame, active, phase, null, phase === 'results' && !$('recap').open)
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
  trialTarget(trialBest(storage, profile?.id, course.seed))
  $('profileHint').textContent = profile
    ? ''
    : t('Nettspill krever bekreftet e-post. For delt skjerm holder det med et navn.')
  $('nick').readOnly = !!profile
  if (profile) $('nick').value = profile.name
  $('rushLogin').hidden = !!profile
  $('rushLoginJoin').hidden = $('rushRegister').hidden = true
}
function offerRegistration(room) {
  registerRoom = room
  $('rushLogin').hidden = true
  $('rushLoginJoin').hidden = $('rushRegister').hidden = false
  $('rushLoginJoin').focus()
}
async function enter(room, register = false) {
  if (room !== 'public' && room !== 'new' && room !== 'split' && !/^[A-Z0-9]{6}$/.test(room)) {
    $('message').textContent = t('Skriv inn romkoden på seks tegn.')
    $('code').focus()
    return
  }
  profileHint()
  const name = nickname($('nick').value)
  if (!name) {
    if (register || room !== 'split') offerRegistration(room)
    $('message').textContent = t('Velg et navn på 1–16 tegn med minst én bokstav eller ett tall.')
    $('nick').focus()
    return
  }
  if (!currentProfile()) storage.setItem('nick', name)
  storage.setItem('rush-color', color)
  // Local split screen works with a nickname alone — no email gate.
  if (room === 'split' && !register) {
    sound.unlock()
    const host = currentProfile() || { name, emailVerified: false, id: 'local-split' }
    split.setup({ ...host, name: host.name || name })
    return
  }
  if (!register && !currentProfile()) return offerRegistration(room)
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
  joinRoom(room, name)
}
function joinRoom(room, name, seat) {
  $('message').textContent = seat ? t('Prøver å koble til igjen …') : t('Kobler til …')
  link = connect(
    { type: 'join', name, color, room, start: 0 },
    {
      activity: showActivity,
      profileId: currentProfile()?.id,
      seat,
      async authorize(challenge) {
        try {
          const { model, outfit } = playableWardrobe()
          return await profileRequest('rush', { challenge, look: { model, outfit } })
        } catch (err) {
          if (err.status === 404) throw Error('Fjordrush krever spillerprofil.')
          throw Error(err.status ? t(err.message) : 'Kunne ikke bekrefte profilen. Prøv på nytt.')
        }
      },
      retry: (left) => toast(left ? t('Prøver å koble til igjen … {0} s', left) : t('Prøver å koble til igjen …'), 0),
      ack: (m) => prediction.acknowledge(m, performance.now()),
      welcome(m) {
        prediction.welcome(m)
        myId = m.id
        $('roomId').textContent = m.room
        history.replaceState(null, '', '?rom=' + m.room)
        toast('')
        if (state?.phase === 'race') input(controls.read())
      },
      update,
      error(message) {
        prediction.reset()
        state = previous = training = focus = previewId = myId = null
        rosterKey = ''
        highlights.dispose()
        podium.dispose()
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
function renderColors() {
  $('colors').replaceChildren()
  const labels = [t('Rød'), t('Blå'), t('Grønn'), t('Oransje'), t('Lilla'), t('Marineblå')]
  if (storage.getItem(wardrobeKey)) {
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
}
function setup() {
  split = bindSplit({
    view, sound, mode, raceCue, launchFrame, recap, play, getCourse: () => course, getColor: () => color,
  })
  $('nick').value = currentProfile()?.name || nickname(storage.getItem('nick'))
  $('rushRegister').onclick = () => enter(registerRoom, true)
  async function login(room) {
    $('message').textContent = ''
    const result = await signIn()
    if (!result) return
    if (result === 'register') {
      offerRegistration(room || $('code').value.trim().toUpperCase() || 'public')
      $('nick').focus()
      return
    }
    storage.setItem('nick', result.name)
    cacheProfile(result)
    saveWardrobe(result.wardrobe)
    color = playableWardrobe().color
    renderColors()
    lineup()
    profileHint()
    if (room) await enter(room)
  }
  $('rushLogin').onclick = () => login()
  $('rushLoginJoin').onclick = () => login(registerRoom)
  if (invited) $('code').value = invited.slice(0, 6)
  renderColors()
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
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && trial && !trial.result && !$('settings').open) $('menu').click()
  })
  $('trial').onclick = () => beginTrial()
  $('trialAgain').onclick = $('restartTrial').onclick = () => beginTrial(trial?.practice)
  const challenge = !invited && readChallenge(location.hash)
  if (challenge) {
    const button = $('sectorChallenge')
    button.hidden = false
    button.textContent = t('Slå vennen din · Etappe {0}', challenge.sector + 1)
    button.onclick = () => {
      const hill = challenge.seed === course.seed ? course : createCourse(challenge.seed)
      const reference = challengeLine(hill, { id: 'solo', start: 0 }, challenge)
      if (reference) beginTrial({ reference, sector: challenge.sector, friend: true })
      else toast(t('Kunne ikke spille av etappen.'))
    }
  }
  $('trialBack').onclick = exitTrial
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
    if (state.hostId === myId && me().ready) {
      if (laneTimer) ready(true)
      link.send({ type: 'start' })
    } else ready(!me().ready)
  }
  $('start').oninput = () => {
    previewId = myId
    camera.reset()
    // A dragged range can emit at display refresh rate. Sample the latest
    // lane, and let an explicit ready/start action flush it immediately.
    const room = link
    laneTimer ??= setTimeout(() => {
      laneTimer = null
      if (room === link && state?.phase === 'lobby' && me()) ready(me().ready)
    }, 100)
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
    if (trial || split.active) sound.pause(true)
    $('settings').showModal()
  }
  $('settings').onclose = () => {
    if ($('settings').open) return
    shell.retime()
    sound.pause(false)
  }
  function cameraUI() {
    $('rushCamera').textContent = t('Kamera · ') + t(cameraLabels[view.camera])
  }
  cameraUI()
  $('rushCamera').onclick = () => {
    view.camera = cycleCamera(view.camera)
    cameraUI()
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
    if (trial) return exitTrial()
    link?.stop()
    location.replace('/fjordrush.html')
  }
  $('replay').onclick = () => play(null)
  reelOwner = currentProfile()?.id
  function checkOwner() {
    if (reelOwner === currentProfile()?.id) return
    $('lastClips').hidden = $('filmReady').hidden = true
    if (!state) {
      play(null)
      reelOwner = currentProfile()?.id
    }
  }
  window.addEventListener('profilechange', checkOwner)
  window.addEventListener('storage', checkOwner)
  const lastClips = recallReel(reelOwner)
  if (lastClips.length) {
    archive(lastClips)
    if (lastClips[0].frames[0].looks) loadWorkshop().catch(() => {})
  }
  window.addEventListener('keydown', (e) => {
    if ((!state && !trial && !split.active && !replay) || e.repeat || $('settings').open) return
    if (trial && !$('trialBoard').hidden) {
      if (e.code === 'Escape') exitTrial()
      return
    }
    if ($('recap').open) {
      if (e.code === 'Escape' || e.code === 'Space' || e.code === 'Enter') {
        e.preventDefault()
        recap.close()
      }
      return
    }
    if (e.code === 'Escape') {
      e.preventDefault()
      if (!$('atlas').hidden) showMap(false)
      else if (replay) play(null)
      else $('menu').click()
    }
    if (e.code === 'KeyC' && !replay && !e.altKey && !e.metaKey && !e.ctrlKey &&
        (split.active || trial || training || (state?.phase === 'race' && !watching()))) {
      $('rushCamera').click()
    }
    if (e.code === 'KeyM' && !$('showMap').hidden) $('showMap').click()
  })
  window.addEventListener('pagehide', () => {
    link?.park()
    sound.dispose()
    highlights.dispose()
  })
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) location.reload()
  })
}
// Named scenes for screenshots (?debug=1): the lobby preview, and the solo
// time trial on the daily course at the countdown and in the race, advanced
// in fixed 1/60 s steps without input.
const rushScenes = { lobby: 0, countdown: 0.5, race: 7 }
function setRushScene(name) {
  if (!Object.hasOwn(rushScenes, name) || state || split?.active) throw Error(name)
  if (replay) play(null)
  if (name === 'lobby') {
    if (trial) exitTrial()
  } else {
    beginTrial()
    for (let t = 0; t < rushScenes[name]; t += 1 / 60) trial.advance(1 / 60)
  }
  invalidateEntry()
  refreshCabin = true
  draw(performance.now(), 0)
  return { state: name, phase: trial?.frame.phase ?? 'entry', s: trial?.frame.riders[0]?.s }
}
function rushDebug() {
  return {
    state: () => ({
      playMode: trial?.frame.phase ?? state?.phase ?? 'entry',
      trial: Boolean(trial),
      sector: trial?.practice?.sector,
      training: Boolean(training),
      split: Boolean(split?.active),
      rider: snapshotRun(trial?.frame.riders[0] ?? racer()),
      tier: view.tier,
    }),
    camera: () => ({
      follow: view.camera ?? null,
      shot: trial?.frame.phase ?? state?.phase ?? 'entry',
      available: Boolean(view.pose),
      ...cameraSnapshot(view.pose),
    }),
    scenes: () => Object.keys(rushScenes),
    setScene: setRushScene,
  }
}
formDisabled(true)
async function load() {
  view = await makeView($('view'), $('tags'), () => split?.active ? 'left' : myId ?? 'preview')
  shell.host = view.host
  await Promise.all([ridersReady, view.ready])
  makeCourse(dailySeed())
  lineup()
  setup()
  const profile = currentProfile()
  const seat = takeSeat(invited, profile?.id, performance.getEntriesByType('navigation')[0]?.type)
  if (seat && profile?.emailVerified) {
    // Restoring a room skips the normal sound-unlocking Join gesture.
    window.addEventListener('pointerdown', sound.unlock, { once: true })
    window.addEventListener('keydown', sound.unlock, { once: true })
    joinRoom(invited, profile.name, seat)
  } else formDisabled(false)
  toast('')
}
function fail(err) {
  console.error(err)
  toast('')
  $('message').textContent = t('Kunne ikke laste fjellet. Sjekk WebGL og prøv igjen.')
  $('retry').hidden = $('retry').disabled = false
  $('retry').onclick = () => location.reload()
}
await shell.boot()
