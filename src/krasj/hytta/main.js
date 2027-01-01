import { frameQueue } from '../../gpu/frame-queue.js'
import { TV, STATIC_AT, RESUME_AT, directTVHit, signoffPhase } from './signoff.js'
import { ERUPT, APEX } from './chimney.js'
import { metal, mac, portable, profileUrl } from './profile.js'
import { benchmarkTape, crashMeter, benchmarkKey, benchmarkBest, finishBenchmark } from './benchmark.js'
import { OBJECTS } from './layout.js'
import { cameraSnapshot, snapshotRun } from '../../debug-api.js'
import { BREAK, createShell } from '../../core/shell.js'
import { language } from '../../i18n.js'
import { createAudio } from './audio.js'
import { createUI } from './ui.js'
import { direction, direct, motionFrames } from './direction.js'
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
const previous = bestFilm()
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
let phase = 'loading',
  view,
  run = freshRun(),
  shot = direction(),
  tape = [],
  film
let bench
let measurements = []
let time = 0,
  stepping = false
// The shared mode shell (src/core/shell.js). Each camera shot sets the
// playback rate, so a tick lasts 1/rate ticks of real time (stride).
const shell = createShell(
  {
    name: 'hytta',
    load: boot,
    fail,
    pre: () => phase === 'paused',
    throttle,
    update,
    simulating: () => stepping,
    stride: () => 1 / cameraShot().rate,
    step: tick,
    late,
    render: (alpha, dt, now) => {
      render(dt)
      measure(now)
    },
    resize() {
      if (bench) stopReplay()
      render(0)
      showBest()
    },
    // A hidden tab or a lost device stops the broadcast and any benchmark.
    pause() {
      programme.pause()
      if (bench) stopReplay()
    },
    dispose({ persisted }) {
      programme.pause()
      if (!persisted) audio.dispose()
    },
    debug: debug(),
  },
  { canvas, units: HZ, maxDelta: 0.1 },
)
const frame = () => film?.run ?? run
const cameraShot = () => film?.shot ?? shot

const motion = motionFrames()
let moving = false
let cut = -1

function setCut(value) {
  cut = value
  document.body.toggleAttribute('data-signoff', cut >= 0)
}

function advance(r, edit, mask, at) {
  step(r, mask)
  direct(edit, r, reduced, at)
}

function change(next, resume = false) {
  if (next !== 'paused' && !resume && cut >= 0) setCut(-1)
  if (next !== 'run' && next !== 'replay') programme.pause()
  moving = false
  phase = next
  shell.clock.acc = 0
  shell.retime()
  time = frame().tick / HZ
  ui.update(frame(), phase)
  audio.update(frame(), phase, view.camera, 0, cameraShot().rate, cut)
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
    if (run.chimneyAt) at = run.chimneyAt
    else if (at < 0) at = run.finishAt
    while (r.tick < at - HZ * 1.35 && !r.done) advance(r, edit, inputs[r.tick], at)
  }
  film = {
    run: r,
    inputs,
    at,
    origin: phase,
    shot: edit,
    until: highlight && !run.chimneyAt ? at + HZ * 1.35 : inputs.length,
  }
  change('replay')
}
// Reuse replay playback so no run, medal or best film gets recorded.
const customLoad = new URLSearchParams(location.search).has('debris')
const testKey = () => (customLoad ? null : benchmarkKey(canvas, reduced))
function showBest() {
  ui.resolution(canvas)
  const key = testKey()
  ui.benchmarkBest(key ? benchmarkBest(key) : 0)
}
function benchmark() {
  if (phase !== 'ready' || !view || film) return
  measurements = []
  const inputs = benchmarkTape()
  bench = { lap: 0, meter: crashMeter(), key: testKey(), nextLabel: 0 }
  play(inputs, false)
  ui.benchmarkLabel(0)
}

function nextLap() {
  const result = bench.meter.result()
  if (!result || bench.key !== testKey()) return stopReplay()
  if (bench.lap) measurements.push({ ...result, broken: film.run.events.length, score: film.run.score })
  if (++bench.lap <= 2) {
    bench.meter = crashMeter()
    film.run = freshRun()
    film.shot = direction()
    change('replay')
    ui.benchmarkLabel(bench.lap)
    return
  }
  const report = finishBenchmark(measurements, bench.key)
  stopReplay()
  if (report) {
    showBest()
    ui.benchmarkReport(report, canvas)
  }
}

function stopReplay() {
  if (!film) return
  bench = null
  const next = film.origin
  film = null
  change(next)
}
const ui = createUI({
  start,
  benchmark,
  restart: start,
  goals,
  pause: () => {
    if (phase === 'run') change('paused')
  },
  resume: () => {
    if (phase === 'paused') change('run', true)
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
  // Keep the last intact TV pose until the broadcast has gone dark.
  const fraction = cut >= 0 ? 0 : shell.clock.acc * rate
  const image = moving || cut >= 0 ? motion.sample(frame(), fraction) : frame()
  if (moving) motion.shot.age = (image.tick - motion.shot.cut) / HZ
  view.draw(
    image,
    moving ? image.tick / HZ : time,
    bench ? 'run' : phase,
    dt,
    moving ? motion.shot : edit,
    rate,
    !!bench,
    cut,
  )
  ui.update(frame(), phase)
  audio.update(frame(), phase, view.camera, dt, rate, cut)
}
// No simulation runs behind these panels. Keep the snowfall, TV and
// northern lights alive without drawing at 120 Hz while choosing a line.
function throttle() {
  return portable && (phase === 'ready' || phase === 'result') ? 32 : 0
}
function update(dt) {
  if (cut >= 0) {
    cut += dt
    if (cut >= RESUME_AT) {
      setCut(-1)
      moving = false
    }
    render(dt)
    return false
  }
  stepping = phase === 'run' || !!film
  if (!stepping) time += dt
}
function tick() {
  const firstHit = frame().events.length
  motion.before(frame(), cameraShot())
  moving = true
  if (film) {
    const r = film.run
    advance(r, film.shot, film.inputs[r.tick], film.at)
    if (r.done || r.tick >= film.until) {
      if (bench) nextLap()
      else stopReplay()
    }
  } else {
    const mask = run.jumpAt < 0 ? ui.mask() : 0
    tape.push(mask)
    advance(run, shot, mask)
    if (run.done) {
      record(run, tape)
      change('result')
    }
  }
  // Only a live crossing counts. Seeking a highlight and benchmarking
  // must not insert a pause or alter the measured workload.
  if (moving && !bench && directTVHit(frame().events, firstHit)) {
    setCut(programme.error ? STATIC_AT : 0)
    shell.clock.acc = 0
    return BREAK
  }
}
function late() {
  if (stepping) time = frame().tick / HZ
}
function measure(now) {
  if (bench && film.run.s >= 18 && !film.run.finishAt) {
    bench.meter.sample(now, view.renderer.info.render.triangles)
    if (now >= bench.nextLabel && bench.meter.fps) {
      ui.benchmarkLabel(bench.lap, bench.meter.fps)
      bench.nextLabel = now + 500
    }
  }
}

// Fly the benchmark line and the straight line (fireworks crate) through
// the cabin behind the loading label, so the fragments, fire, chimney,
// nordlys and fireworks pipelines exist before the first real run.
function warmDraws() {
  const draws = [() => view.draw(freshRun(), 0, 'ready', 0, direction(), 1, false)]
  for (const tape of [benchmarkTape(), []]) {
    const r = freshRun(),
      edit = direction()
    for (const goal of [-22, 3, 13, 19, 21, 25, 28, 33.5, 47.5, 51, Infinity])
      draws.push(() => {
        while (!r.done && r.s < goal && r.tick < 60 * HZ) advance(r, edit, tape[r.tick] ?? 0)
        view.draw(r, r.tick / HZ, r.done ? 'result' : 'run', 1 / 60, edit, edit.rate, false)
      })
  }
  draws.push(() => view.draw(freshRun(), 0, 'ready', 0, direction(), 1, false))
  return draws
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
    impact: 20.88,
    feast: 28,
    cascade: 33.5,
    tree: 34.9,
    lounge: 25,
    kitchen: 26,
    games: 32,
    finale: 42,
    firebox: 48.23,
    chimney: 48.23,
    nordlys: 48.23,
    fireworks: 60,
    barrage: 60,
    result: 51,
  }
  return {
    ready: () => !!view,
    camera: () => cameraSnapshot(view.camera),
    state: () => {
      const r = frame()
      return {
        ...snapshotRun(r),
        targets: OBJECTS.length,
        benchmark: measurements.slice(),
        lap: bench?.lap,
        finishAt: r.finishAt,
        chimneyAt: r.chimneyAt,
        phase,
        combo: r.bestCombo,
        broken: r.events.length,
        secondary: r.secondary,
        platters: r.platters,
        tvBroken: !!r.broken[TV.id],
        tvPlaying: !programme.paused,
        tvTime: programme.currentTime,
        signoff: signoffPhase(cut),
        launched: r.jumpAt >= 0,
        angle: r.angle,
        speed: r.speed,
        shot: cameraShot().kind,
        rate: cut >= 0 ? 0 : cameraShot().rate,
      }
    },
    scenes: Object.keys(scenes),
    paused(value) {
      if (bench) stopReplay()
      if (value) programme.pause()
    },
    setScene(name) {
      if (!Object.hasOwn(scenes, name)) throw new Error('Unknown scene')
      if (bench) stopReplay()
      film = null
      run = freshRun()
      tape = []
      shot = direction()
      const bonus = { firebox: 0.21, chimney: ERUPT + 0.075, nordlys: APEX }[name]
      // Reproduce each line with legal pre-launch inputs only.
      const left = name === 'games' || name === 'lounge' || name === 'side'
      const right = name === 'kitchen' || name === 'tree'
      const turn = right ? 32 : name === 'lounge' ? 8 : 42
      // The straight line's debris knocks over the fireworks crate.
      const fuse = { fireworks: 1.1, barrage: 3.2 }[name]
      const lit = () => fuse && run.fireworksAt && run.tick - run.fireworksAt >= fuse * HZ
      while (!run.done && run.s < scenes[name] && run.tick < 60 * HZ && !lit()) {
        const ticksLeft = ((LIP - run.s) / run.v) * HZ
        let mask = 0
        if (run.jumpAt < 0) {
          if (bonus) mask = 1
          if (name === 'bell') {
            // Skim around the chandelier, then cross back over the table.
            const dx = -2.65 - run.x - run.vx * 0.09
            mask = 1 | (ticksLeft <= 1.5 ? 8 : Math.abs(dx) < 0.14 ? 0 : dx < 0 ? 4 : 8)
          }
          if (ticksLeft <= turn) mask |= left ? 4 : right ? 8 : 0
        }
        tape.push(mask)
        advance(run, shot, mask)
      }
      while (bonus && run.chimneyAt && !run.done && run.tick - run.chimneyAt < bonus * HZ) {
        tape.push(0)
        advance(run, shot, 0)
      }
      change(run.done ? 'result' : run.tick ? 'run' : 'ready')
      render(0)
      return snapshotRun(run)
    },
  }
}
async function boot() {
  view = await makeView(canvas, programme)
  // makeView() has moved to another renderer profile: nothing to run here.
  if (!view) throw leaving
  shell.host = view.host
  if (metal) shell.mode.afterRender = frameQueue(view.renderer.backend.device.queue)
  await view.prewarm(warmDraws())
  if (mac && !portable && canvas.dataset.rendererBackend === 'webgpu') {
    const link = document.getElementById('metal')
    link.href = profileUrl(!metal)
    link.hidden = false
  }
  change('ready')
  programme.preload = 'auto'
  render(0)
  showBest()
  arrival.remove()
}
const leaving = Symbol('leaving')
function fail(error) {
  if (error === leaving) return
  console.error(error)
  const retry = document.createElement('button')
  retry.textContent = language === 'nb' ? 'Prøv igjen' : 'Try again'
  retry.onclick = () => location.reload()
  const back = document.createElement('a')
  back.href = '/krasj.html'
  back.textContent = language === 'nb' ? 'Til fjellbygda' : 'Back to the village'
  arrival.replaceChildren(retry, back)
}
shell.boot()
