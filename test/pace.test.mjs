import { test } from 'node:test'
import assert from 'node:assert/strict'
import { HZ, KPH, METRE, SECOND } from '../src/physics.js'
import { startFree, stepFree } from '../src/freeride.js'
import { createDescent } from '../src/wild.js'

test('Speed agrees with 3D displacement and peak speed includes touchdown', () => {
  const mountain = createDescent(123456)
  const r = startFree(0, mountain)
  let peak = 0,
    flightSamples = 0
  while (r.status === 'running' && r.tick < 3500) {
    const { x, y, s, air, flight, longest } = r
    stepFree(r, 0, mountain)
    const speed = KPH * Math.hypot(r.vx, r.vy, r.v)
    peak = Math.max(peak, speed)
    if (air && r.air) {
      const travelled = METRE * Math.hypot(r.x - x, r.y - y, r.s - s)
      assert.ok(Math.abs((travelled * HZ * 3.6) / SECOND - speed) < 1e-7)
      assert.equal(r.longest, longest)
      flightSamples++
    }
    if (flight && !r.air && r.status === 'running') assert.ok(r.longest >= flight)
  }
  assert.ok(flightSamples > 100)
  assert.ok(r.top * KPH > peak && r.top * KPH - peak < 0.1)
})
