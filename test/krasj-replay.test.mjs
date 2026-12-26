import test from 'node:test'
import assert from 'node:assert/strict'
import {
  advance,
  decodeRun,
  encodeRun,
  highlightMoments,
  practiceFrom,
  practiceStarter,
  replay,
  watchRun,
} from '../src/krasj/run.js'
import { HZ, MAX_TICKS } from '../src/krasj/physics.js'

const controls = [
  [0, 1],
  [36, 9],
  [128, 1],
  [246, 17],
  [256, 1],
  [400, 0],
  [924, 4],
  [980, 0],
]

test('Krasj film links preserve every input edge, including a hands-off run', () => {
  for (const inputs of [[], controls, [[MAX_TICKS - 1, 31]]]) {
    const film = encodeRun(inputs)
    assert.match(film, /^#film2=[a-zA-Z0-9_-]*$/)
    assert.deepEqual(decodeRun(film), { inputs, legacy: false })
  }
  for (const hash of ['#film3=', '#film1=AB', '#film1=xx*=', '#film1=' + 'A'.repeat(MAX_TICKS * 4 + 4)]) {
    assert.equal(decodeRun(hash), null)
  }
  for (const inputs of [
    [[1, 32]],
    [[MAX_TICKS, 0]],
    [
      [2, 1],
      [2, 4],
    ],
    [
      [21, 1],
      [9, 8],
    ],
  ]) {
    assert.equal(decodeRun(encodeRun(inputs)), null)
  }
})

test('Krasj scrubbing restores the same collisions, twists, score and tracks', () => {
  const run = watchRun(controls)
  const film = replay(run, controls, false)
  assert.equal(film.duration, run.tick / HZ)
  const middle = structuredClone(film.seek(film.duration / 2).frame)
  assert.ok(middle.events.length > 0 && middle.trail.length > 0)
  assert.deepEqual(film.seek(Infinity).frame, run)
  assert.deepEqual(film.seek(film.duration / 2).frame, middle)
  assert.equal(film.seek(-1).frame.tick, 0)
  assert.deepEqual(film.seek(film.duration).frame, run)
})

test('Krasj highlights visit successive impacts and respect reduced motion and camera overrides', () => {
  const run = watchRun(controls)
  const film = replay(run, controls, true)
  assert.ok(film.duration > 0 && film.duration < run.tick / HZ)
  let last = 0
  const angles = new Set()
  for (let i = 0; i <= 90; i++) {
    const t = (i * film.duration) / 90
    const { angle, frame } = film.seek(t)
    angles.add(angle)
    assert.ok(frame.tick >= last)
    last = frame.tick
    assert.equal(film.seek(t, 'auto', true).angle, 'follow')
    assert.equal(film.seek(t, 'high').angle, 'high')
  }
  assert.equal(angles.size, highlightMoments(run).length)
  assert.ok(angles.size >= 2)
})

test('Original links still use the frozen village, including narrow timing windows', () => {
  for (const [code, points] of [
    ['', 8033],
    ['AAAFACkB', 7901],
    ['AAAFACoB', 19506],
    ['AAAFACsB', 9604],
  ]) {
    const { inputs, legacy } = decodeRun('#film1=' + code)
    assert.ok(legacy)
    const r = watchRun(inputs, legacy)
    assert.equal(r.score, points)
    const film = replay(r, inputs, false)
    film.seek(film.duration)
    film.seek(0.1)
    assert.deepEqual(film.seek(Infinity).frame, r)
  }
})

test('Repeated Krasj rewinds restore exact frames across control changes and checkpoint boundaries', () => {
  const inputs = [...controls, [9 * HZ, 1], [10 * HZ, 0]]
  const run = watchRun(inputs)
  const film = replay(run, inputs, false)
  film.seek(Infinity)
  film.seek(11)
  const earlier = film.seek(10).frame
  const copy = structuredClone(earlier)
  for (const tick of [9 * HZ, 9 * HZ + 1, 10 * HZ, 10 * HZ + 1, 9 * HZ - 1, 240, 119, run.tick, 9 * HZ]) {
    const expected = practiceFrom(inputs, tick).run
    assert.deepEqual(film.seek(tick / HZ).frame, expected)
  }
  assert.deepEqual(earlier, copy)
})

test('A wrapped checkpoint slot never restores a later second, including without structuredClone', (t) => {
  t.mock.method(globalThis, 'structuredClone', () => assert.fail('Replay must work without structuredClone'))
  const run = watchRun([])
  const film = replay(run, [], false)
  for (const second of [10, 2, 10, 9, 1, 15, 5, 17.5, 7.5, 2, 0]) {
    assert.deepEqual(film.seek(second).frame, practiceFrom([], second * HZ).run)
  }
  assert.deepEqual(film.seek(Infinity).frame, run)
})

test('The live frame cannot mutate a checkpoint through pending debris, launches or trail points', () => {
  const film = replay(watchRun([]), [], false)
  const expected = practiceFrom([], 10 * HZ).run
  for (let pass = 0; pass < 2; pass++) {
    const frame = film.seek(10).frame
    assert.deepEqual(frame, expected)
    frame.pending[0].tick++
    frame.events.find((event) => event.launches.length).launches[0].tick++
    frame.trail[0].x++
    frame.route[0] = 'changed'
    frame.precisionMarks[0]++
    frame.broken[0] = !frame.broken[0]
    film.seek(10 + 1 / HZ)
  }
  assert.deepEqual(film.seek(10).frame, expected)
})

test('Repeated practice restores an isolated checkpoint even after a different finish', () => {
  const tick = watchRun(controls).tick - 2 * HZ
  const history = [...controls.map((row) => row.slice()), [tick, 2]]
  const restart = practiceStarter(history, tick)
  history[0][1] = 0
  const expected = practiceFrom(controls, tick)
  for (const mask of [1, 4, 0]) {
    const attempt = restart()
    assert.deepEqual(attempt, expected)
    attempt.inputs[0][1] = 0
    attempt.inputs.push([tick, mask])
    while (!attempt.run.done) advance(attempt.run, mask)
    assert.deepEqual(attempt.run, watchRun([...controls, [tick, mask]]))
  }
  assert.deepEqual(practiceStarter([], tick)(), practiceFrom([], tick))
  assert.deepEqual(practiceStarter(controls, 0)(), practiceFrom([], 0))
})
