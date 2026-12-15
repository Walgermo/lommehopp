import test from 'node:test'
import assert from 'node:assert/strict'
import { row, width, dx, eject, flow } from '../src/flow.js'
import { snowContact, createRun } from '../src/physics.js'
import { createJump, stepJump } from '../src/jump.js'
const band = (id) => row(id, 0, 0, new Float32Array(width), 0, -0.48)
const sum = (a) => a.reduce((x, y) => x + y, 0)
const deposited = (a) => dx * (sum(a.m) + sum(a.solid))
test('Ejected powder flows downhill, conserves volume and settles even after a large impulse', () => {
  const cells = Array.from({ length: 12 }, (_, i) => band(i))
  for (const side of [-1, 1]) eject(cells[2], side, 0.012, 33, 1)
  for (let i = 0; i < 36; i++) {
    flow(cells, 0.4)
    assert.ok(Math.abs(sum(cells.map(deposited)) - 0.024) < 2e-6)
    for (const a of cells) assert.ok(a.m.every((x) => x >= 0) && a.solid.every((x) => x >= 0))
  }
  assert.ok(deposited(cells[3]) > 0)
  assert.ok(cells.every((a) => sum(a.m) === 0))
})
test('No transport across gaps in the track during flight', () => {
  const a = band(0),
    b = band(7)
  eject(a, 1, 0.014, 27, 0.6)
  for (let i = 0; i < 36; i++) flow([a, b], 0.4)
  assert.equal(deposited(b), 0)
})
function slide(lean, hard, deep) {
  const r = { ...createRun(), lean, hard, deep, v: 18, air: 0, load: 1 }
  for (let i = 0; i < 14; i++) snowContact(r, r.v)
  return r
}
test('Pressure from the loaded edge increases penetration and powder costs more energy than ice', () => {
  const ice = slide(0, 1, 0),
    soft = slide(0, 0, 0.8)
  assert.ok(soft.sink > ice.sink && soft.resistance > ice.resistance)
  assert.ok(slide(1, 0, 0.8).edgeDepth > 0 && slide(-1, 0, 0.8).edgeDepth < 0)
  soft.air = 0.07
  snowContact(soft, 18)
  assert.equal(soft.throwL + soft.throwR + soft.sink + soft.resistance, 0)
  assert.equal(soft.bed, null)
})
test('Jump resets inrun friction and displaces fresh snow on landing', () => {
  const r = createJump()
  while (r.status === 'running' && r.tick < 3000) stepJump(r)
  assert.ok(r.took && r.impact > 0 && r.throwL > 0 && r.throwR > 0)
  assert.equal(r.hard, 0)
})

test('Miniatyrmål bevarer tyngdeakselerasjon og bruker faktisk tid', async () => {
  const { METRE, SECOND, step, DT, LENGTH } = await import('../src/physics.js')
  assert.ok(Math.abs(METRE / (SECOND * SECOND) - 1) < 1e-8)
  assert.equal(2.65 * METRE, 0.212)
  assert.equal(LENGTH * METRE, 33.6)
  const r = createRun(0),
    start = r.y
  for (let i = 0; i < 20; i++) step(r)
  const elapsed = 20 * DT * SECOND
  assert.equal(r.ms, Math.round(elapsed * 1000))
  assert.ok(Math.abs((r.vy * METRE) / SECOND + 9.81 * elapsed) < 0.002)
  assert.ok(Math.abs((start - r.y) * METRE - 0.5 * 9.81 * elapsed ** 2) < 0.001)
})
