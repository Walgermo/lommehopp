import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hopPad } from '../src/hop-pad.js'
import { createRun, step, controls } from '../src/physics.js'

test('Ett trykk gir én sats. Kort trykk slipper før vinkelstyringen starter.', () => {
  const pad = hopPad()
  const run = createRun()
  while (run.tick < 196) step(run, 0)
  pad.down(5, 412, run)
  pad.release(5, false)
  step(run, controls(0, pad.pitch(run), pad.takeImpulse()))
  assert.ok(run.air > 0)
  assert.equal(pad.takeImpulse(), false)
  for (let i = 0; i < 15; i++) {
    assert.equal(pad.pitch(run), 0)
    step(run, 0)
  }
  pad.down(7, 412, run)
  pad.release(7, false)
  assert.equal(pad.takeImpulse(), false)
  assert.equal(pad.pitch(run), 1)
  for (let i = 0; i < 9; i++) step(run, controls(0, pad.pitch(run)))
  assert.equal(pad.pitch(run), 0)
  assert.ok(run.trim > 0)
})
test('Hold, dra opp og dra tilbake styrer samme svev. Andre fingre endrer ikke vinkelen.', () => {
  const pad = hopPad()
  const r = { tick: 100, s: 10, air: 0 }
  pad.down(1, 500, r)
  assert.equal(pad.takeImpulse(), true)
  r.air = 0.2
  r.tick += 11
  assert.equal(pad.pitch(r), 1)
  pad.down(2, 501, r)
  pad.move(2, 440)
  pad.release(2, true)
  assert.equal(pad.pitch(r), 1)
  pad.move(1, 480)
  assert.equal(pad.pitch(r), -1)
  pad.move(1, 488)
  assert.equal(pad.pitch(r), -1)
  pad.move(1, 499)
  assert.equal(pad.pitch(r), 1)
  pad.release(1, true)
  assert.equal(pad.pitch(r), 0)
  r.air = 0
  pad.down(3, 500, r)
  pad.release(3, true)
  assert.equal(pad.takeImpulse(), false)
})
