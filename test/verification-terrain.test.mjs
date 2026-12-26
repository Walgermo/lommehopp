import assert from 'node:assert/strict'
import { test } from 'node:test'
import { replayFall } from '../fall-score.mjs'
import { createMountain, startFree, stepFree } from '../src/freeride.js'
import { verificationTerrain } from '../verification-terrain.mjs'

function verify(mountain, start) {
  const run = startFree(start, mountain)
  while (run.status === 'running' && run.tick < 12000) stepFree(run, 0, mountain)
  const fall = run.status === 'crash' ? replayFall(run, 'modern', mountain) : null
  return { run, fall }
}

test('shared terrain produces the same independent finishes and fall as fresh mountains', () => {
  const seed = 123456
  const mountain = verificationTerrain(seed, false)
  assert.ok(Object.isFrozen(mountain))
  for (const items of [mountain.obstacles, mountain.trees, mountain.shoots]) {
    assert.ok(Object.isFrozen(items))
    assert.ok(items.every(Object.isFrozen))
  }
  for (const start of [0, 9, 5, 0]) {
    const shared = verificationTerrain(seed, false)
    assert.equal(shared, mountain)
    const actual = verify(shared, start)
    assert.deepEqual(actual, verify(createMountain(seed), start))
    if (start === 9) assert.ok(actual.fall.total > 0)
    else assert.equal(actual.run.status, 'finished')
  }
})

test('four static seeds fit, the fifth evicts the oldest and tours stay independent', () => {
  const seed = 342100
  const first = verificationTerrain(seed, false)
  const tour = verificationTerrain(seed, true)
  assert.notEqual(tour, first)
  assert.notEqual(verificationTerrain(seed, true), tour)
  for (let i = 1; i <= 3; i++) assert.equal(verificationTerrain(seed + i, false).seed, seed + i)
  assert.throws(() => verificationTerrain(0, false), RangeError)
  assert.equal(verificationTerrain(seed, false), first)
  verificationTerrain(seed + 4, false)
  const rebuilt = verificationTerrain(seed, false)
  assert.notEqual(rebuilt, first)
  assert.deepEqual(rebuilt.obstacles, first.obstacles)
})
