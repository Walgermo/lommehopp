import { cameraSnapshot, installGameDebug, snapshotRun } from '../../debug-api.js'
import { language } from '../../i18n.js'
import { createAudio } from './audio.js'
import { createUI } from './ui.js'
import { direction, direct } from './direction.js'
import { programmeVideo } from './television.js'
import { makeView } from './view.js'
import { HZ, LIP, START, freshRun, step } from './physics.js'
import { record, bestFilm, goals } from './records.js'

const canvas = document.getElementById('view')
const arrival = document.getElementById('arrival')
arrival.querySelector('span').textContent =
  language === 'nb' ? 'Fyrer i peisen …' : 'Lighting the fireplace …'
const programme = programmeVideo()
const audio = createAudio(programme)
document.addEventListener('visibilitychange', () => {
  if (document.hidden) programme.pause()
})
const previous = bestFilm()
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
let phase = 'loading',
  view,
  run = freshRun(),
  shot = direction(),
  tape = [],
  film
let last = 0,
  elapsed = 0,
  held = false,
  time = 0
const frame = () => film?.run ?? run
const cameraShot = () => film?.shot ?? shot

function advance(r, edit, mask, at) {
  step(r, mask)
  direct(edit, r, reduced, at)
}

function change(next) {
  if (next !== 'run' && next !== 'replay') programme.pause()
  phase = next
  elapsed = 0
  last = performance.now()
  time = frame().tick / HZ
  ui.update(frame(), phase)
  audio.update(frame(), phase, view.camera, 0, cameraShot().rate)
}
function start() {
  if (!view || film) return
  audio.unlock()
  run = freshRun()
  shot = direction()
  tape = []
  change('run')
}
function play(inputs, highlight) {
  if (film || !view || !inputs.length) return
  audio.unlock()
  const r = freshRun()
  const edit = direction()
  let at = -1
  if (highlight) {
    // Follow the biggest combination of impacts in a half-second window.
    let left = 0,
      sum = 0,
      peak = 0
    for (const event of run.events) {
      sum += event.points
      while (run.events[left].tick < event.tick - HZ / 2) sum -= run.events[left++].points
      if (sum > peak) {
        peak = sum
        at = event.tick
      }
    }
    if (at < 0) at = run.finishAt
    while (r.tick < at - HZ * 1.35 && !r.done) advance(r, edit, inputs[r.tick], at)
  }
  film = { run: r, inputs, at, origin: phase, shot: edit }
  change('replay')
}
function stopReplay() {
  if (!film) return
  const next = film.origin
  film = null
  change(next)
}
const ui = createUI({
  start,
  restart: start,
  goals,
  pause: () => {
    if (phase === 'run') change('paused')
  },
  resume: () => {
    if (phase === 'paused') change('run')
  },
  replay: (slow) => play(tape, slow),
  watchBest: previous ? () => play(previous, false) : null,
  stopReplay,
  mute: (value) => {
    audio.mute(value)
    if (!value) audio.unlock()
  },
  music: (value) => {
    audio.setMusic(value)
    if (value) audio.unlock()
  },
})
audio.mute(ui.muted)
audio.setMusic(ui.music)

function render(dt) {
  const edit = cameraShot()
  const rate = edit.rate
  view.draw(frame(), time, phase, dt, edit, rate)
  ui.update(frame(), phase)
  audio.update(frame(), phase, view.camera, dt, rate)
}
function loop(now) {
  requestAnimationFrame(loop)
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000))
  last = now
  if (held || phase === 'paused' || document.hidden) return
  if (phase === 'run' || film) {
    elapsed += dt * HZ
    while (elapsed >= 1 / cameraShot().rate) {
      elapsed -= 1 / cameraShot().rate
      if (film) {
        const r = film.run
        advance(r, film.shot, film.inputs[r.tick], film.at)
        if (r.done || r.tick >= film.inputs.length || (film.at >= 0 && r.tick >= film.at + HZ * 1.35))
          stopReplay()
      } else {
        const mask = run.jumpAt < 0 ? ui.mask() : 0
        tape.push(mask)
        advance(run, shot, mask)
        if (run.done) {
          record(run, tape)
          change('result')
        }
      }
    }
    time = frame().tick / HZ
  } else time += dt
  render(dt)
}

function debug() {
  const scenes = {
    ready: START,
    crest: -22,
    approach: 3,
    lip: 13,
    side: 18.55,
    bell: 47.5,
    window: 19,
    impact: 20.18,
    feast: 27,
    cascade: 33.5,
    tree: 34.9,
    lounge: 25,
    kitchen: 26,
    games: 32,
    finale: 42,
    result: 51,
  }
  installGameDebug({
    mode: 'hytta',
    ready: () => !!view,
    canvas: () => canvas,
    renderer: () => view.renderer,
    camera: () => cameraSnapshot(view.camera),
    state: () => {
      const r = frame()
      return {
        ...snapshotRun(r),
        phase,
        combo: r.bestCombo,
        broken: r.events.length,
        secondary: r.secondary,
        platters: r.platters,
        tvPlaying: !programme.paused,
        tvTime: programme.currentTime,
        launched: r.jumpAt >= 0,
        angle: r.angle,
        speed: r.speed,
        shot: cameraShot().kind,
        rate: cameraShot().rate,
      }
    },
    scenes: Object.keys(scenes),
    setPaused: (value) => {
      held = value
      if (held) programme.pause()
    },
    setScene(name) {
      if (!Object.hasOwn(scenes, name)) throw new Error('Unknown scene')
      film = null
      run = freshRun()
      tape = []
      shot = direction()
      // Reproduce each line with legal pre-launch inputs only.
      const left = name === 'games' || name === 'lounge' || name === 'side'
      const right = name === 'kitchen' || name === 'tree'
      const turn = name === 'tree' ? 8 : name === 'lounge' ? 12 : 42
      while (!run.done && run.s < scenes[name] && run.tick < 60 * HZ) {
        const ticksLeft = ((LIP - run.s) / run.v) * HZ
        let mask = 0
        if (run.jumpAt < 0) {
          if (name === 'bell' && ticksLeft <= 25) mask = 1
          if (name === 'lounge' || name === 'tree') mask = 2
          if (ticksLeft <= turn) mask |= left ? 4 : right ? 8 : 0
        }
        tape.push(mask)
        advance(run, shot, mask)
      }
      change(run.done ? 'result' : run.tick ? 'run' : 'ready')
      render(0)
      return snapshotRun(run)
    },
  })
}
async function boot() {
  try {
    view = await makeView(canvas, programme)
    change('ready')
    render(0)
    debug()
    window.addEventListener('resize', () => render(0))
    window.addEventListener('pagehide', (e) => {
      programme.pause()
      if (!e.persisted) audio.dispose()
    })
    arrival.remove()
    requestAnimationFrame(loop)
  } catch (error) {
    console.error(error)
    const retry = document.createElement('button')
    retry.textContent = language === 'nb' ? 'Prøv igjen' : 'Try again'
    retry.onclick = () => location.reload()
    const back = document.createElement('a')
    back.href = '/krasj.html'
    back.textContent = language === 'nb' ? 'Til fjellbygda' : 'Back to the village'
    arrival.replaceChildren(retry, back)
  }
}
boot()
