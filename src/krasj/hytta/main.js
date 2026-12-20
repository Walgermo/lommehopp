import { cameraSnapshot, installGameDebug, snapshotRun } from '../../debug-api.js'
import { language } from '../../i18n.js'
import { createAudio } from './audio.js'
import { createUI } from './ui.js'
import { OBJECTS, TABLE } from './layout.js'
import { programmeVideo } from './television.js'
import { makeView } from './view.js'
import { HZ, freshRun, step } from './physics.js'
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
let phase = 'loading',
  view,
  run = freshRun(),
  tape = [],
  film
let last = 0,
  elapsed = 0,
  held = false,
  time = 0
const frame = () => film?.run ?? run

function change(next) {
  if (next !== 'run' && next !== 'replay') programme.pause()
  phase = next
  elapsed = 0
  last = performance.now()
  time = frame().tick / HZ
  ui.update(frame(), phase)
  audio.update(frame(), phase, view.camera, 0)
}
function start() {
  if (!view || film) return
  audio.unlock()
  run = freshRun()
  tape = []
  change('run')
}
// Only cut to the first platter if the skier really clips it. A jump
// over dinner or a late turn into the aisle keeps its own tracking shot.
function platterShot(inputs) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return 0
  const sample = freshRun()
  while (sample.tick < inputs.length && sample.s < TABLE[0].s) {
    step(sample, inputs[sample.tick])
    const hit = sample.events[0]
    if (hit) return OBJECTS[hit.id].kind === 'ribbe' && hit.source < 0 ? (sample.x < 0 ? 1 : -1) : 0
  }
  return 0
}
function insertAngle() {
  return film && film.run.s >= 16.6 && film.run.s < 21.14 ? film.angle : 0
}
function play(inputs, highlight) {
  if (film || !view || !inputs.length) return
  audio.unlock()
  const r = freshRun()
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
    while (r.tick < at - HZ * 1.35 && !r.done) step(r, inputs[r.tick])
  }
  film = { run: r, inputs, at, origin: phase, angle: highlight ? 0 : platterShot(inputs) }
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

function render(dt, rate = 1) {
  view.draw(frame(), time, phase, dt, insertAngle(), rate)
  ui.update(frame(), phase)
  audio.update(frame(), phase, view.camera, dt)
}
function loop(now) {
  requestAnimationFrame(loop)
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000))
  last = now
  if (held || phase === 'paused' || document.hidden) return
  let rate = 1
  if (phase === 'run' || film) {
    // Ease into the slow section without changing the physics clock.
    const edge = film?.at >= 0 ? Math.abs(film.run.tick - film.at) / HZ : 2
    const k = Math.max(0, Math.min(1, (edge - 0.45) / 0.45))
    rate = insertAngle() ? 0.36 : 0.32 + 0.68 * k * k * (3 - 2 * k)
    elapsed += dt * HZ * rate
    while (elapsed >= 1) {
      elapsed--
      if (film) {
        const r = film.run
        step(r, film.inputs[r.tick])
        if (r.done || r.tick >= film.inputs.length || (film.at >= 0 && r.tick >= film.at + HZ * 1.35))
          stopReplay()
      } else {
        const mask = ui.mask()
        tape.push(mask)
        step(run, mask)
        if (run.done) {
          record(run, tape)
          change('result')
        }
      }
    }
    time = frame().tick / HZ
  } else time += dt
  render(dt, rate)
}

function debug() {
  const scenes = {
    ready: 0,
    crest: 5,
    approach: 10,
    lip: 13,
    side: 18.55,
    bell: 47.5,
    window: 19,
    impact: 20.3,
    feast: 25,
    cascade: 33.5,
    tree: 34.9,
    lounge: 25,
    kitchen: 26,
    games: 32,
    finale: 46,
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
        kicks: r.kicks,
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
      const x =
        name === 'side'
          ? -3
          : name === 'kitchen'
            ? 7.5
            : name === 'games' || name === 'lounge'
              ? -5.7
              : name === 'tree'
                ? 5.5
                : 0
      while (!run.done && run.s < scenes[name] && run.tick < 60 * HZ) {
        const dx = x - run.x - run.vx * 0.22
        const mask =
          absSteer(dx) |
          (name === 'bell'
            ? (run.s >= 29 && run.kicks === 3) || (run.s >= 45 && run.kicks === 2)
              ? 17
              : 1
            : 0)
        tape.push(mask)
        step(run, mask)
      }
      change(run.done ? 'result' : run.tick ? 'run' : 'ready')
      render(0)
      return snapshotRun(run)
    },
  })
}
function absSteer(dx) {
  return Math.abs(dx) < 0.24 ? 0 : dx < 0 ? 4 : 8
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
