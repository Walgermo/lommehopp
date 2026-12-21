// Numerical proof of render interpolation: with the shared fixed-step clock a
// display frame runs a varying number of 120 Hz steps, so the raw state moves
// in uneven jumps. The interpolated pose must advance evenly, never move
// backwards, survive slow motion, and snap at discontinuities.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fixedStep, renderPose } from '../src/core/fixed-step.js'
import { hashState } from '../src/core/state-hash.js'
import { createRun, step, DT, SECOND } from '../src/physics.js'
import { interpolator } from '../src/krasj/interpolation.js'
import { createRace, stepRace } from '../src/rush/race.js'
import { localMotion } from '../src/rush/local-motion.js'

const KEYS = [
  'x',
  'y',
  's',
  'yaw',
  'pitch',
  'roll',
  'lean',
  'trim',
  'bank',
  'sink',
  'vx',
  'v',
  'vy',
  'snowRoll',
]

// Main-game loop shape: sim time = real dt * rate / SECOND, 120 Hz steps.
function play(hz, frames, rate = () => 0.5, steer = () => 0) {
  const r = createRun(0)
  const clock = fixedStep(DT)
  const pose = renderPose(KEYS)
  const raw = [],
    drawn = [],
    steps = []
  for (let f = 0; f < frames && r.status === 'running'; f++) {
    clock.add(rate(f) / hz / SECOND)
    while (clock.due() && r.status === 'running') {
      pose.before(r)
      step(r, steer(r.tick))
      clock.consume()
    }
    steps.push(clock.steps)
    raw.push(r.s)
    drawn.push(r.status === 'running' ? pose.sample(r, clock.alpha).s : r.s)
  }
  return { raw, drawn, steps, r }
}
const diffs = (a) => a.slice(1).map((v, i) => v - a[i])
// 95th percentile of the frame-to-frame change in per-frame travel, relative
// to the mean travel. Steady motion scores ~0; a 3/4 step alternation ~0.3.
function judder(series) {
  const d = diffs(series)
  const mean = d.reduce((a, b) => a + b, 0) / d.length
  const jerk = diffs(d)
    .map(Math.abs)
    .sort((a, b) => a - b)
  return jerk[Math.floor(jerk.length * 0.95)] / mean
}

for (const hz of [60, 120, 144]) {
  test(`Interpolert posisjon går jevnt ved ${hz} Hz skjerm, rå tilstand hakker`, () => {
    // Skip the first second, where the run starts from rest.
    const { raw, drawn, steps } = play(hz, hz * 6)
    const from = hz
    const rawJ = judder(raw.slice(from)),
      drawnJ = judder(drawn.slice(from))
    assert.ok(new Set(steps.slice(from)).size >= 2, 'frames take different step counts')
    assert.ok(rawJ > 0.25, 'raw judder ' + rawJ)
    assert.ok(drawnJ < 0.03, 'interpolated judder ' + drawnJ)
    assert.ok(
      diffs(drawn).every((d) => d >= 0),
      'never backwards',
    )
    console.log(
      JSON.stringify({
        hz,
        steps: [...new Set(steps.slice(from))],
        rawJudder: +rawJ.toFixed(3),
        drawnJudder: +drawnJ.toFixed(4),
      }),
    )
  })
}

test('Konstant fart: hvert bilde flytter nøyaktig like langt med interpolering', () => {
  for (const hz of [60, 120, 144]) {
    const state = { tick: 0, s: 0 }
    const clock = fixedStep(DT)
    const pose = renderPose(['s'])
    const raw = [],
      drawn = []
    for (let f = 0; f < 600; f++) {
      clock.add(0.5 / hz / SECOND)
      while (clock.due()) {
        pose.before(state)
        state.tick++
        state.s += 0.25
        clock.consume()
      }
      raw.push(state.s)
      drawn.push(pose.sample(state, clock.alpha).s)
    }
    const step = (0.25 * 0.5) / hz / SECOND / DT
    const travel = diffs(drawn.slice(10))
    assert.ok(
      travel.every((d) => Math.abs(d - step) < 1e-9),
      hz + ' Hz',
    )
    assert.ok(new Set(diffs(raw.slice(10))).size >= 2, 'raw alternates step counts')
  }
})

test('Sakte film og fartsskifte holder bildet jevnt og fremover', () => {
  // Main-game rates: 0.5 normal, 0.125 near the finish, 0.075 macro cut.
  const rate = (f) => (f < 240 ? 0.5 : f < 480 ? 0.125 : f < 600 ? 0.075 : 0.5)
  const { raw, drawn } = play(120, 900, rate)
  assert.ok(diffs(drawn).every((d) => d >= 0))
  // In slow motion most frames run no step at all: raw stands still, the pose moves.
  const slow = diffs(raw.slice(500, 600))
  assert.ok(slow.filter((d) => d === 0).length > 60)
  assert.ok(diffs(drawn.slice(500, 600)).every((d) => d > 0))
  assert.ok(judder(drawn.slice(500, 600)) < 0.05)
})

test('Rendering endrer aldri simuleringstilstanden', () => {
  const r = createRun(1)
  const pose = renderPose(KEYS)
  for (let i = 0; i < 300; i++) {
    pose.before(r)
    step(r, i > 100 ? 1 : 0)
  }
  const before = hashState(r)
  for (const alpha of [0, 0.3, 0.99, 1]) pose.sample(r, alpha)
  assert.equal(hashState(r), before)
  const image = pose.sample(r, 0.25)
  assert.notEqual(image, r)
  assert.equal(image, pose.sample(r, 0.5), 'one reused pose object, no per-frame allocation')
  assert.equal(image.tick, r.tick)
})

test('Diskontinuiteter blir aldri interpolert: reset, hopp i tid og uten forrige steg', () => {
  const pose = renderPose(KEYS)
  const a = createRun(0)
  for (let i = 0; i < 200; i++) step(a, 0)
  pose.before(a)
  step(a, 0)
  assert.notEqual(pose.sample(a, 0.5), a)
  // A new run (or a seek) is not one step after the stored state.
  const b = createRun(5)
  assert.equal(pose.sample(b, 0.5), b)
  step(a, 0)
  assert.equal(pose.sample(a, 0.5), a, 'two steps since before() snaps')
  pose.before(a)
  step(a, 0)
  pose.cut()
  assert.equal(pose.sample(a, 0.5), a)
  // Angles take the short way round a whole turn.
  const spin = renderPose(['pitch'], { angles: ['pitch'] })
  spin.before({ tick: 0, pitch: 3.1 })
  assert.ok(Math.abs(spin.sample({ tick: 1, pitch: 3.1 - 2 * Math.PI + 0.1 }, 0.5).pitch - 3.15) < 1e-9)
})

test('Fast steg: alfa, maks antall steg og negativ forsinkelse', () => {
  const clock = fixedStep(1, 4)
  clock.add(2.5)
  let n = 0
  while (clock.due()) {
    clock.consume()
    n++
  }
  assert.equal(n, 2)
  assert.equal(clock.alpha, 0.5)
  clock.add(10.25)
  n = 0
  while (clock.due()) {
    clock.consume()
    n++
  }
  assert.equal(n, 4, 'capped')
  assert.ok(clock.acc < 1 && clock.alpha >= 0)
  clock.reset(-0.21)
  assert.equal(clock.alpha, 0)
  assert.equal(clock.due(), false)
})

test('Krasj-interpolatoren gir samme bilde som før (ett tikk bak, brøk-tikk)', () => {
  const motion = interpolator(3, 'air')
  const run = {
    tick: 4,
    x: 1,
    s: 10,
    y: 2,
    pitch: 0,
    yaw: 0,
    roll: 0,
    spin: 0,
    lean: 0,
    shock: 0,
    v: 14,
    vx: 0,
    air: 0,
    broken: new Uint8Array(3),
    hits: 1,
  }
  motion.before(run)
  const next = { ...run, tick: 5, x: 1.5, s: 10.12, air: 0.2, broken: Uint8Array.of(0, 1, 0), hits: 2 }
  const image = motion.sample(next, 0.25)
  assert.equal(image.x, 1 + 0.5 * 0.25)
  assert.equal(image.s, 10 + (10.12 - 10) * 0.25)
  assert.equal(image.air, 0.05)
  assert.equal(image.tick, 4.25)
  assert.equal(image.hits, 1, 'other fields from the older state')
  assert.deepEqual([...image.broken], [0, 0, 0])
})

test('Fjordrush lokalt løp: 60 Hz fysikk tegnes jevnt på 144 Hz skjerm', () => {
  const slope = {
    length: 1050,
    width: 65,
    height: (x, s) => 4 + 0.45 * (1050 - s),
    surface: () => 'snow',
    obstacles: [],
  }
  const race = createRace(slope, [{ id: 'a', name: 'A', color: '#000', start: 0 }])
  const inputs = new Map([['a', { steer: 0, tilt: 0, jump: false }]])
  const clock = fixedStep(1 / 60)
  const motion = localMotion()
  const raw = [],
    drawn = []
  for (let f = 0; f < 144 * 4; f++) {
    clock.add(1 / 144)
    while (clock.due()) {
      motion.before(race)
      stepRace(race, inputs)
      clock.consume()
    }
    raw.push(race.riders[0].s)
    drawn.push(motion.sample({ ...race, phase: 'race' }, clock.alpha).riders[0].s)
  }
  const from = 144
  assert.ok(judder(raw.slice(from)) > 0.5)
  assert.ok(judder(drawn.slice(from)) < 0.03, String(judder(drawn.slice(from))))
})
