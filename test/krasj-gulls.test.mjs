import test from 'node:test'
import assert from 'node:assert/strict'
import { Scene } from 'three/webgpu'
import { gulls } from '../src/krasj/gulls.js'
import { HZ } from '../src/krasj/physics.js'

test('Pier birds respond to impacts, rewind without history and hold still in reduced motion', () => {
  const scene = new Scene()
  const reduced = { matches: false }
  const update = gulls(scene, { evening: false, reduced, mobile: false, tier: 1 })
  assert.equal(scene.children.length, 1)
  const mesh = scene.children[0]
  const frame = { s: 343, tick: 14 * HZ, events: [] }
  function positions(time) {
    update(frame, time)
    const coords = mesh.geometry.attributes.position.array
    assert.ok(coords.every(Number.isFinite))
    return coords.slice()
  }
  const empty = positions(14)
  frame.events.push({ tick: 14 * HZ - 36, kind: 'bell' })
  const startled = positions(14)
  assert.notDeepEqual(startled, empty)
  positions(16)
  assert.deepEqual(positions(14), startled)
  frame.events.length = 0
  assert.deepEqual(positions(14), empty)
  reduced.matches = true
  const still = positions(14)
  frame.events.push({ tick: 14 * HZ, kind: 'sled', zone: 'pier' })
  assert.deepEqual(positions(16), still)
})
