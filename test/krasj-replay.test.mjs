import test from 'node:test'
import assert from 'node:assert/strict'
import { decodeRun, encodeRun, replay, watchRun } from '../src/krasj/run.js'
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
    assert.match(film, /^#film1=[a-zA-Z0-9_-]*$/)
    assert.deepEqual(decodeRun(film), inputs)
  }
  for (const hash of ['#film2=', '#film1=AB', '#film1=xx*=', '#film1=' + 'A'.repeat(MAX_TICKS * 4 + 4)]) {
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
  assert.deepEqual([...angles], ['left', 'close', 'right'])
})
