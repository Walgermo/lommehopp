import assert from 'node:assert/strict'
import test from 'node:test'
import { create } from '../src/campaign/alpine.js'

// All controls below enter through the campaign's public 120 Hz clock.
// Neither a scene nor browser-local storage is required for the simulation.
function play(stop, controls = () => ({}), pin = 0) {
  stop.reset(pin)
  for (let i = 0; i < 3600; i++) {
    const outcome = stop.step(controls(i))
    if (outcome) {
      assert.equal(stop.step({}), undefined, 'A completed attempt can only report once')
      assert.ok(outcome.detail)
      if (!outcome.won) assert.deepEqual(outcome.stats, {})
      return outcome
    }
  }
  assert.fail('Attempt did not finish within 30 seconds')
}

test('The summit is hands off, retains the exact pin and fails on a tree', () => {
  const stop = create('summit')
  assert.deepEqual(play(stop, () => ({ demo: true })).stats, { ms: 6343, pin: 0 })
  const moving = () => ({ right: true, action: true, up: true })
  assert.deepEqual(play(stop, moving, 1).stats, { ms: 6240, pin: 1 })
  assert.equal(play(stop, moving, 5).won, false)
  assert.deepEqual(play(stop, () => ({ guided: true })).stats, { ms: 6343, pin: 0 })
})

test('The fork takes the awarded exit, with both controls and assisted one-tap turns', () => {
  const stop = create('fork')
  for (const side of [-1, 1]) {
    const key = side === -1 ? 'left' : 'right'
    const expected = { line: -side }
    assert.deepEqual(play(stop, () => ({ demo: true, side })).stats, expected)
    assert.deepEqual(play(stop, (t) => ({ [key]: t >= 240 && t < 430 })).stats, expected)
    assert.deepEqual(play(stop, (t) => ({ guided: true, [key]: t === 60 })).stats, expected)
    assert.equal(play(stop, () => ({ [key]: true })).won, false)
  }
  // No stale direction, no automatic exit in guided play, no endless run.
  assert.equal(play(stop, () => ({ guided: true, side: 1 })).won, false)
  assert.equal(play(stop).won, false)
})

test('Rock Hop needs an actual clearance and finish. Assisted input must be armed each run', () => {
  const stop = create('rock')
  const preview = play(stop, () => ({ demo: true }))
  assert.ok(preview.stats.clearance > 0)
  assert.deepEqual(
    play(stop, (t) => ({ guided: true, action: t === 1 })),
    preview,
  )
  assert.equal(play(stop, () => ({ guided: true })).won, false)
  assert.equal(play(stop, (t) => ({ action: t === 925 })).won, false)
  assert.ok(play(stop, (t) => ({ action: t === 975 })).stats.clearance > 0)
  assert.equal(play(stop, (t) => ({ action: t === 975, right: t > 1050 })).won, false)
})

test('Air mail requires both a positive takeoff mark and a standing landing', () => {
  const stop = create('jump')
  assert.deepEqual(play(stop, () => ({ demo: true })).stats, { cm: 304, gate: 10 })
  assert.equal(play(stop, () => ({ guided: true })).won, false)
  assert.equal(play(stop, (t) => ({ action: t === 0 })).won, false)
  assert.deepEqual(play(stop, (t) => ({ guided: true, action: t === 0 })).stats, { cm: 249, gate: 10 })
  // Same takeoff tick after the approach slows down on the cue.
  assert.deepEqual(play(stop, (t) => ({ action: t === 445 })).stats, { cm: 245, gate: 10 })
  assert.equal(play(stop, (t) => ({ guided: true, action: t === 0 }), 9).won, false)
})
