import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createRun,
  step,
  height,
  slope,
  HZ,
  MAX_TICKS,
  ENTRY,
  EXIT,
  FINISH,
  GATES,
  HALF_WIDTH,
} from '../src/pond/physics.js'
import { demoMask } from './pond-demo.mjs'

function run(input = () => 0) {
  const r = createRun()
  while (!r.done && r.tick < MAX_TICKS) {
    const score = r.score
    step(r, input(r))
    assert.ok(Number.isInteger(r.score) && r.score >= score)
    assert.ok(r.danger >= 0 && r.danger <= 1)
    assert.ok(r.perfect >= 0 && r.perfect <= r.distance)
    assert.ok(Math.abs(r.x) <= HALF_WIDTH && r.v > 0)
  }
  assert.ok(r.done && r.tick < MAX_TICKS)
  const final = structuredClone(r)
  step(r, 15)
  assert.deepEqual(r, final)
  return r
}

test('Sammenhengende snøprofil med flate overganger til og fra vann', () => {
  assert.equal(height(0), 17)
  assert.equal(height(FINISH), 1.15)
  for (let s = ENTRY - 4; s <= EXIT; s++) {
    assert.equal(height(s), 0)
    assert.equal(slope(s), 0)
  }
  for (let s = 0; s <= FINISH; s += 0.25) {
    const derivative = (height(s + 0.0001) - height(s - 0.0001)) / 0.0002
    assert.ok(Math.abs(derivative - slope(s)) < 0.00001)
  }
})

test('Ett kort løft midtveis er nok. En sen korrigering redder også et begynnende stup', () => {
  for (const start of [45, 86]) {
    let danger = 0
    const r = run((state) => {
      danger = Math.max(danger, state.danger)
      return state.distance >= start && state.distance < start + 4 ? 2 : 0
    })
    if (start === 86) assert.ok(danger > 0.3)
    assert.equal(r.phase, 'finish')
    assert.ok(r.success && r.hits === 0)
    assert.ok(!r.crash && r.danger === 0)
    assert.equal(r.s, FINISH)
    assert.equal(r.distance, EXIT - ENTRY)
    assert.ok(r.finishPoints > 600 && r.score > 2000)
    assert.ok(r.entryAt < r.exitAt && r.exitAt < r.tick)
  }
})

test('Motsatte taster utlignes. Mer fart i tilløpet hjelper, men krever fortsatt balanse', () => {
  const free = run()
  assert.deepEqual(
    run(() => 15),
    free,
  )
  const tuck = run((r) => (r.phase === 'snow' ? 1 : 0))
  assert.ok(tuck.entryAt < free.entryAt)
  assert.ok(free.distance > 80 && free.distance < tuck.distance)
  assert.ok(tuck.distance < EXIT - ENTRY)
  assert.equal(free.crash, 'dive')
  assert.equal(tuck.crash, 'dive')
})

test('Stup, steiling, kant og fartstap låser poeng og distanse før plasket', () => {
  const drag = (r) => {
    if (r.phase !== 'water') return 0
    const left = r.results.length % 2 === 0
    const steer = left ? (r.x > -5 ? 4 : 0) : r.x < 5 ? 8 : 0
    return steer | (r.target - r.trim > 0.06 ? 2 : 0)
  }
  for (const [reason, input] of [
    ['dive', () => 1],
    ['stall', () => 2],
    ['edge', () => 4],
    ['edge', () => 8],
    ['slow', drag],
  ]) {
    let contact
    const r = run((state) => {
      if (state.crash) {
        contact ??= structuredClone(state)
        return 15
      }
      return input(state)
    })
    assert.equal(r.crash, reason)
    assert.equal(r.phase, 'splash')
    assert.equal(r.tick, r.crashAt + 1.4 * HZ)
    assert.ok(!r.success && !r.exitAt && !r.finishPoints)
    assert.equal(r.score, contact.score)
    assert.equal(r.distance, contact.s - ENTRY)
    assert.ok(r.y < contact.y && r.v < contact.v)
  }
})

test('Fem midttreff, perfekt balanse og fartsbonus kan spilles av kun fra tasteskiftene', () => {
  const inputs = new Map()
  let prev = 0,
    speed
  const r = run((state) => {
    const mask = demoMask(state)
    if (state.tick === state.exitAt) speed = state.v
    if (mask !== prev) inputs.set(state.tick, mask)
    return (prev = mask)
  })
  assert.equal(r.hits, GATES.length)
  assert.equal(r.perfect, EXIT - ENTRY)
  assert.deepEqual(
    r.results.map((g) => g.points),
    [250, 375, 500, 625, 750],
  )
  assert.ok(r.results.every((g) => g.hit && g.center))
  assert.equal(r.finishPoints, 600 + Math.round(20 * speed))
  assert.equal(r.score, 15 * (EXIT - ENTRY) + 2500 + r.finishPoints)
  assert.ok(r.tick > 11 * HZ && r.tick < 14 * HZ)
  let mask = 0
  assert.deepEqual(
    run((state) => (mask = inputs.get(state.tick) ?? mask)),
    r,
  )
})

test('En bom bryter serien, og det er færre poeng ytterst i porten', () => {
  const miss = run((r) => (r.results.length === 2 ? demoMask(r) & 3 : demoMask(r)))
  assert.deepEqual(
    miss.results.map((g) => g.points),
    [250, 375, 0, 250, 375],
  )
  assert.equal(miss.hits, 4)
  const wide = run((r) => {
    if (r.phase === 'water' && !r.results.length) {
      return r.x + 0.16 * r.vx > -1.6 ? 4 : 0
    }
    return demoMask(r)
  })
  assert.ok(wide.results[0].hit && !wide.results[0].center)
  assert.equal(wide.results[0].points, 150)
  assert.equal(wide.results[1].multiplier, 1.5)
})
