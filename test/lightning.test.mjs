import assert from 'node:assert/strict'
import test from 'node:test'
import { float, vec2, vec3 } from 'three/tsl'
import { lightning, lightningEnabled, stormAt } from '../src/gpu/lightning.js'

test('a sky fork requires explicit opt-in and daytime overcast', () => {
  assert.equal(lightningEnabled('?vaer=skyet&lyn=1'), true)
  for (const query of ['', '?lyn=1', '?vaer=skyet', '?vaer=skyet&lyn=0', '?vaer=sol&lyn=1',
    '?vaer=sno&lyn=1', '?vaer=skyet&lyn=1&natt=1', '?vaer=skyet&lyn=1&dag=1']) {
    assert.equal(lightningEnabled(query), false, query)
  }
})

test('build the bolt for a park sky ray', () => {
  assert.equal(lightning(vec3(-0.97, 0.2, 0.1), float(0.002), vec3(1), float(0.5), vec2(1, 1)).isNode, true)
})

test('the distant forks fade gradually and switch only under dark clouds', () => {
  let previous = stormAt(0, false)
  for (let tick = 1; tick <= 19 * 120; tick++) {
    const current = stormAt(tick / 120, false)
    assert.ok(current.x >= 0 && current.x <= 1)
    assert.ok(Math.abs(current.x - previous.x) < 0.014)
    if (current.y !== previous.y) assert.equal(current.x + previous.x, 0)
    previous = current
  }
  assert.deepEqual(stormAt(3.15, false).toArray(), [1, 1])
  assert.deepEqual(stormAt(11.5, false).toArray(), [1, -1])
  for (const time of [0, 2, 5, 10, 14, 19]) assert.equal(stormAt(time, false).x, 0)
})

test('storm follows the replay clock and stays still with reduced motion', () => {
  const frame = stormAt(3.45, false)
  assert.ok(frame.x > 0 && frame.x < 1)
  const scratch = stormAt(11.5, false)
  assert.deepEqual(stormAt(3.45, false, scratch), frame)
  for (const time of [0, 3.15, 11.5, 19, 150]) assert.deepEqual(stormAt(time, true).toArray(), [1, 1])
})
