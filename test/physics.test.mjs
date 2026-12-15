import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRun, step, LENGTH } from '../src/physics.js'

function race(start, steer = () => 0, observe = () => {}) {
  const state = createRun(start)
  for (let i = 0; i < 7200 && state.status === 'running'; i++) {
    step(state, steer(i))
    observe(state)
  }
  assert.notEqual(state.status, 'running')
  return state
}

test('Frislipp fra 37 posisjoner gir forskjellige tider og utfall uten styring', () => {
  const runs = Array.from({ length: 37 }, (_, i) => race(i / 2 - 9))
  const finished = runs.filter((r) => r.status === 'finished')
  const times = finished.map((r) => r.ms)
  assert.ok(finished.length >= 6 && finished.length < 30)
  assert.ok(finished.every((r) => r.s >= LENGTH))
  assert.ok(runs.some((r) => r.reason.includes('tre')))
  assert.ok(runs.some((r) => r.reason.includes('stein')))
  assert.ok(finished.some((r) => r.x > 4) && finished.some((r) => r.x < -4))
  assert.ok(Math.max(...times) - Math.min(...times) > 400)
  console.log(
    JSON.stringify({
      runs: runs.length,
      finished: finished.length,
      fastest: Math.min(...times),
      slowest: Math.max(...times),
    }),
  )
})

test('Samme styring gir samme resultat og styring påvirker linjen', () => {
  const steering = (i) => (i > 35 && i < 160 ? -1 : 0)
  const a = race(0, steering)
  assert.deepEqual(a, race(0, steering))
  assert.notEqual(a.ms, race(0).ms)
})

test('Skien forlater snøen ved hopp. Is gir mindre nedpress enn myk snø', () => {
  let flight = 0,
    ice = 0,
    packed = 0,
    landings = 0
  const r = race(0, undefined, (state) => {
    assert.ok(Number.isFinite(state.y))
    if (state.air > 0) assert.equal(state.sink, 0)
    if (state.air > 0.2 && state.s > 1) flight++
    if (state.shock > 0.5) landings++
    if (state.hard > 0.99 && state.sink > 0 && state.sink < 0.002) ice++
    if (state.hard < 0.01 && state.sink > 0.012) packed++
  })
  assert.equal(r.status, 'finished')
  assert.ok(flight > 120 && ice > 30 && packed > 300 && landings > 0)
})
