import test from 'node:test'
import assert from 'node:assert/strict'
import { freshRun, HZ, step } from '../src/krasj/hytta/physics.js'
import { FIREWORKS, OBJECTS } from '../src/krasj/hytta/layout.js'
import { CEILING, HOLD, fireworksShow, ignition } from '../src/krasj/hytta/fireworks-show.js'

function straight() {
  const r = freshRun()
  while (!r.done && r.tick < 30 * HZ) step(r, 0)
  return r
}

test('The fireworks crate is the last target, so stored films keep their ids', () => {
  assert.equal(FIREWORKS.id, OBJECTS.length - 1)
  assert.equal(FIREWORKS.kind, 'fyrverkeri')
  assert.equal(FIREWORKS.y, 0)
})

test('A straight run knocks the crate over and stays open until the last shell', () => {
  const r = straight()
  const e = ignition(r)
  assert.ok(e, 'the straight line should reach the crate')
  assert.equal(r.fireworksAt, e.tick)
  assert.ok(r.done)
  assert.ok(r.tick - r.fireworksAt >= HOLD * HZ)
  assert.ok(r.tick <= 17 * HZ)
})

test('The show is deterministic and every shell bursts inside the room before the hold ends', () => {
  const e = ignition(straight())
  const a = fireworksShow(e)
  const b = fireworksShow({ ...e })
  assert.deepEqual(
    a.shots.map((s) => [s.at, s.fuse, s.burst]),
    b.shots.map((s) => [s.at, s.fuse, s.burst]),
  )
  assert.ok(a.shots.length >= 20)
  for (const shot of a.shots) {
    assert.ok(shot.at >= 0 && shot.at + shot.fuse <= HOLD - 0.39)
    const { x, y, s } = shot.burst
    assert.ok(
      Math.abs(x) <= 9.7 && y >= 0 && y <= CEILING && s >= 18.2 && s <= 49.6,
      JSON.stringify(shot.burst),
    )
  }
})
