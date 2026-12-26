import assert from 'node:assert/strict'
import test from 'node:test'
import { OBJECTS } from '../src/krasj/hytta/layout.js'
import { HZ, freshRun, step } from '../src/krasj/hytta/physics.js'
import { plankAge } from '../src/krasj/hytta/props.js'

test('A loaded Hytta side board stays beneath its settings until the last one releases', () => {
  const run = freshRun()
  while (run.tick < 520) step(run, run.tick >= 300 && run.tick < 309 ? 8 : 0)
  const hit = run.events.find(e => OBJECTS[e.id].kind === 'banquet')
  assert.equal(hit.tick, 491)
  const table = OBJECTS[hit.id]
  const settings = OBJECTS.filter(o => o.support === hit.id && o.kind === 'julplate' && o.x > 0).map(o => o.id)
  assert.equal(settings.length, 2)
  const hits = []
  for (const event of run.events) hits[event.id] = event
  const end = Math.max(...settings.map(id => hits[id].tick))
  assert.ok(end > 495)
  function age(tick, event = hit, parts = settings) {
    return plankAge(tick, table, event, parts, hits.map(e => e.tick <= tick ? e : null))
  }
  const epsilon = 1 / 16000
  const first = age(end + epsilon)
  assert.ok(first > 0 && first < 0.000001)
  assert.equal(age(end), 0)
  assert.equal(age(end - epsilon), 0)
  assert.equal(age(495), 0)
  assert.equal(age(end + epsilon), first)
  assert.equal(age(end + 1), 1 / HZ)
  for (const event of [{ ...hit, source: 1 }, { ...hit, contactY: 0.3 }]) {
    assert.equal(age(495, event), (495 - hit.tick) / HZ)
  }
  assert.equal(plankAge(hit.tick + HZ / 4 + 1, table, hit, settings, []), 1 / HZ)
  assert.equal(age(495, hit, null), (495 - hit.tick) / HZ)
})
