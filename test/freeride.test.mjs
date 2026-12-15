import { test } from 'node:test'
import assert from 'node:assert/strict'
import { startFree, stepFree, createMountain, dailySeed } from '../src/freeride.js'
import { slideAt } from '../src/finish.js'
import { collision } from '../src/fall.js'

function ride(m, x = 0) {
  const r = startFree(x, m)
  while (r.status === 'running') stepFree(r, 0, m)
  return r
}
test('Fjellkoden følger midnatt i Oslo, også ved sommertid', () => {
  for (const day of ['2026-12-01', '2026-06-01']) {
    const midnight = Date.parse(day + 'T00:00:00' + (day.includes('06-01') ? '+02:00' : '+01:00'))
    assert.notEqual(dailySeed(new Date(midnight - 1)), dailySeed(new Date(midnight)))
    assert.equal(dailySeed(new Date(midnight + 1)), dailySeed(new Date(midnight)))
  }
  assert.throws(() => createMountain(1))
})
test('Samme fjell og styredata gir samme kontakter og score', () => {
  const a = createMountain(123456),
    b = createMountain(123456)
  assert.deepEqual(a.obstacles, b.obstacles)
  assert.deepEqual(ride(a), ride(b))
  const r = ride(a, -6)
  assert.equal(r.status, 'crash')
  assert.equal(collision(r, a).hit[2], 'rock')
  assert.ok(collision(r, a).separate)
  assert.ok(ride(a, 6).points > ride(a).points)
})
test('Fjell fra ulike koder har ulikt terreng, skoggrense og en kjørbar linje', () => {
  const candidates = [123456, 186645, 999999, 100000, 389391, 620083, 842192]
  const signatures = new Set()
  for (const seed of candidates) {
    const m = createMountain(seed)
    assert.ok(m.trees.length && m.trees.every((o) => o[1] >= m.treeline))
    signatures.add(m.height(0, 250))
    const r = ride(m)
    assert.equal(r.status, 'finished')
    assert.ok(r.points >= 100)
    const stop = slideAt(r, 4, m)
    assert.ok(stop.s > m.LENGTH && stop.stoppedFor > 0)
    assert.ok(Math.abs(stop.y - m.height(stop.x, stop.s)) < 0.04)
  }
  assert.equal(signatures.size, candidates.length)
})
test('Et holdt skjær gir poeng én gang. Et motsatt skjær forlenger kombinasjonen', () => {
  const m = createMountain(123456)
  const r = startFree(0, m)
  while (r.s < 8) stepFree(r, 0, m)
  while (r.prevSide !== 1 && r.tick < 620) stepFree(r, 1, m)
  assert.equal(r.prevSide, 1)
  const old = r.points
  for (let i = 0; i < 4; i++) stepFree(r, 1, m)
  assert.equal(r.points, old)
  while (r.prevSide !== -1 && r.tick < 800 && r.status === 'running') stepFree(r, -1, m)
  assert.equal(r.prevSide, -1)
  assert.ok(r.award > 50)
})
