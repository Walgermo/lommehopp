import test from 'node:test'
import assert from 'node:assert/strict'
import { create } from '../src/campaign/village.js'

function play(stop, controls) {
  stop.reset()
  for (let tick = 0; tick < 6000; tick++) {
    const result = stop.step(controls(tick))
    if (!result) continue
    assert.ok(result.detail)
    assert.equal(stop.step({}), undefined)
    if (!result.won) assert.deepEqual(result.stats, {})
    return result
  }
  assert.fail('Campaign segment did not end')
}

for (const [id, button] of Object.entries({ park: 'down', cafe: 'right', cabin: 'up', pond: 'up' })) {
  test(id + ' previews, assists and retries use an independent run', () => {
    const stop = create(id)
    const demo = play(stop, () => ({ demo: true }))
    assert.equal(demo.won, true)
    assert.ok(Object.values(demo.stats).every(Number.isFinite))
    assert.equal(play(stop, () => ({})).won, false)
    assert.equal(play(stop, (t) => ({ guided: true, [button]: t === 50 })).won, true)
    assert.equal(play(stop, () => ({ guided: true })).won, false)
  })
}

test('Park keeps an early scoring trick through a later crash and counts variety', () => {
  const park = create('park')
  const first = play(park, (t) => ({ down: t < 500 || (t >= 1100 && t <= 1140) }))
  assert.deepEqual(first.stats, { tricks: 1, variety: 1, points: 625 })
  const pair = play(park, (t) => ({ down: t < 500, up: t >= 1000 && t < 1176 }))
  assert.equal(pair.stats.tricks, 2)
  assert.equal(pair.stats.variety, 2)
})

test('A timed right turn breaks café glass, a turn all the way misses', () => {
  const cafe = create('cafe')
  assert.ok(play(cafe, (t) => ({ right: t < 180 })).stats.chain > 0)
  assert.equal(play(cafe, () => ({ right: true })).won, false)
})

test('Only the high centre line hits the chandelier among these launches', () => {
  const cabin = create('cabin')
  assert.ok(play(cabin, () => ({ up: true })).stats.secondary > 0)
  assert.equal(play(cabin, () => ({ down: true })).won, false)
  assert.equal(play(cabin, () => ({ up: true, right: true })).won, false)
})

test('Solvika needs both the gate count and a dry finish in the same crossing', () => {
  const pond = create('pond')
  const demo = play(pond, () => ({ demo: true }))
  assert.deepEqual(demo.stats, { gates: 5, centres: 5 })
  assert.match(pond.hud(), /2\/2 \+3/)
  const skim = play(pond, (t) => ({ up: t < 330, down: t > 350 && (t - 350) % 165 < 8 }))
  assert.deepEqual(skim.stats, { gates: 2, centres: 1 })
  // With no trim the straight line dives after the second gate. A small
  // right turn plus assisted trim reaches shore but misses four gates.
  const dive = play(pond, () => ({}))
  const dry = play(pond, (t) => ({ guided: true, up: t === 1, right: t > 10 && t < 35 }))
  assert.ok(!dive.won && !dry.won)
  assert.notEqual(dive.detail, dry.detail)
})

test('A player can claim the park stamp after scoring, never before a landing', () => {
  const park = create('park')
  assert.equal(park.canClaim(), false)
  for (let tick = 0; tick < 700; tick++) {
    assert.equal(park.step({ down: tick < 500, claim: tick === 410 }), undefined)
  }
  assert.equal(park.canClaim(), true)
  const result = park.step({ claim: true })
  assert.ok(result.won)
  assert.deepEqual(result.stats, { tricks: 1, variety: 1, points: 625 })
  assert.equal(park.step({ claim: true }), undefined)
  park.reset()
  assert.equal(park.canClaim(), false)
  assert.equal(play(park, () => ({ claim: true })).won, false)
})

test('The cabin stamp requires a chandelier hit and allows waiting for debris bonuses', () => {
  const cabin = create('cabin')
  const quick = play(cabin, () => ({ up: true, claim: true }))
  assert.ok(quick.won)
  assert.equal(cabin.canClaim(), false)
  const waited = play(cabin, () => ({ up: true }))
  assert.ok(waited.stats.secondary >= quick.stats.secondary)
  assert.equal(play(cabin, () => ({ down: true, claim: true })).won, false)
})

test('The tip gauge follows the skier on water and clears on reset', () => {
  const pond = create('pond')
  assert.equal(pond.balance(), null)
  for (let tick = 0; tick < 1200 && pond.balance() === null; tick++) pond.step({ up: true })
  const entry = pond.balance()
  assert.ok(Number.isFinite(entry))
  for (let tick = 0; tick < 12; tick++) pond.step({ down: true })
  assert.ok(pond.balance() > entry)
  const lifted = pond.balance()
  for (let tick = 0; tick < 12; tick++) pond.step({ up: true })
  assert.ok(pond.balance() < lifted)
  pond.reset()
  assert.equal(pond.balance(), null)
})
