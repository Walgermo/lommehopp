import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  createRun,
  step,
  controls,
  HOP_BUFFER_TICKS,
  HOP_COYOTE_TICKS,
} from '../src/physics.js'

function settle() {
  const r = createRun()
  while (r.tick < 196) step(r, 0)
  assert.equal(r.air, 0)
  return r
}

function leaveGround(r) {
  while (r.status === 'running' && r.tick < 2400) {
    const grounded = r.air === 0
    step(r, 0)
    if (grounded && r.air > 0 && r.s > 8) return r
  }
  throw new Error('skier never left the snow')
}

test('Coyote hop still fires shortly after leaving the snow', () => {
  const r = leaveGround(settle())
  const left = r.tick
  while (r.tick < left + Math.min(4, HOP_COYOTE_TICKS) && r.air > 0) step(r, 0)
  assert.ok(r.air > 0)
  const before = r.vy
  step(r, controls(0, 0, true))
  assert.equal(r.hopTick, r.tick)
  assert.ok(r.vy > before)
})

test('A hop pressed in the air fires on landing inside the buffer window', () => {
  const r = leaveGround(settle())
  while (r.air > 0 && r.status === 'running') {
    const probe = structuredClone(r)
    let landIn = 0
    while (probe.air > 0 && landIn < HOP_BUFFER_TICKS + 2) {
      step(probe, 0)
      landIn++
    }
    if (probe.air === 0 && landIn > 0 && landIn <= HOP_BUFFER_TICKS) break
    step(r, 0)
  }
  assert.ok(r.air > 0)
  const pressed = r.tick
  step(r, controls(0, 0, true))
  assert.notEqual(r.hopTick, r.tick)
  while (r.hopTick == null && r.air > 0 && r.status === 'running') step(r, 0)
  assert.ok(r.hopTick > pressed)
  assert.ok(r.hopTick - pressed <= HOP_BUFFER_TICKS + 1)
})

test('A mid-air hop outside coyote and buffer does not add a second impulse', () => {
  const r = settle()
  step(r, controls(0, 0, true))
  const hopped = r.hopTick
  for (let i = 0; i < HOP_COYOTE_TICKS + 2; i++) step(r, 0)
  const before = r.vy
  step(r, controls(0, 0, true))
  assert.equal(r.hopTick, hopped)
  assert.ok(r.vy <= before + 1e-9)
})

test('Coyote and buffered hops replay from the same input ticks', () => {
  const play = () => {
    const r = settle()
    const inputs = []
    leaveGround(r)
    inputs.push([r.tick, 16])
    step(r, 16)
    while (r.air > 0 && r.status === 'running') step(r, 0)
    return r
  }
  const a = play()
  const b = play()
  assert.deepEqual(a, b)
})
