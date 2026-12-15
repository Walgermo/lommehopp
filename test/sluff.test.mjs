import { test } from 'node:test'
import assert from 'node:assert/strict'
import { exchange } from '../src/sluff.js'
import { createDescent } from '../src/wild.js'
import { startFree, stepFree } from '../src/freeride.js'
import { createRun, step } from '../src/physics.js'
import { collision } from '../src/fall.js'

test('Skredet overfører bevegelsesmengde ved kontakt i begge retninger', () => {
  const ski = { x: 0, s: 0, v: 6, vx: 0, yaw: 0 }
  const p = { x: 0, s: 0, v: 12, vx: 2, size: 0.05, delay: 0, weight: 3, mass: 1 }
  const sim = { snow: [p], step: 1 }
  assert.equal(exchange(sim, { ...ski, x: 3 }), undefined)
  const light = exchange({ snow: [{ ...p, weight: 0.2 }], step: 1 }, ski)
  const hit = exchange(sim, ski)
  assert.ok(hit.ux > light.ux && light.ux > 0 && hit.us > light.us && light.us > 0)
  assert.ok(Math.abs(hit.us + 3 * p.v - 36) < 1e-10)
  assert.ok(Math.abs(hit.ux + 3 * p.vx - 6) < 1e-10)
  assert.ok(exchange(sim, { ...ski, v: 17 }).us < 0)
})

test('Ravnhøa: løperen kan rette seg opp, hoppe fri eller bli dratt over ende', () => {
  const m = createDescent(123456),
    r = startFree(0, m)
  while (r.status === 'running' && r.tick < 300) stepFree(r, Number(r.tick >= 211), m)
  assert.ok(r.snowLoad > 0.9 && Math.abs(r.snowRoll) > 0.2)
  const safe = structuredClone(r),
    air = structuredClone(r),
    replay = structuredClone(r)
  const lastContact = air.snowTrail
  for (let i = 0; i < 10; i++) stepFree(air, i ? 0 : 16, m)
  assert.ok(air.air > 0 && air.snowLoad < r.snowLoad)
  assert.equal(air.snowTrail, lastContact)
  while (safe.status === 'running' && safe.tick < 620) stepFree(safe, 0, m)
  assert.equal(safe.status, 'running')
  assert.equal(safe.snowLoad, 0)
  assert.equal(safe.snowRoll, 0)
  for (const f of [r, replay]) {
    while (f.status === 'running' && f.tick < 410) stepFree(f, 1, m)
    assert.ok(f.swept && collision(f, m).dynamic)
  }
  assert.deepEqual(replay, r)
})

test('Fjellside: snøen tar med hopper og ski samlet', () => {
  const r = createRun(0)
  while (r.status === 'running' && r.tick < 900) step(r, Number(r.tick >= 600))
  assert.ok(r.swept)
  assert.equal(collision(r).separate, false)
})
