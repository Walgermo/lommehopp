import test from 'node:test'
import assert from 'node:assert/strict'
import { Scene } from 'three/webgpu'
import { courseFlock } from '../src/gi/flock.js'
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

test('A shared course flock lifts on approach, rewinds, retints and leaves its scene clean', () => {
  const scene = new Scene()
  const reduced = { matches: false }
  const anchor = { x: -13, s: 242, y: 7, spread: 14, count: 4 }
  const { update, dispose } = courseFlock(scene, anchor, reduced, false)
  assert.equal(scene.children.length, 1)
  const [mesh] = scene.children
  const p = mesh.geometry.attributes.position
  update(2, 10)
  assert.equal(mesh.visible, false)
  update(7, 190)
  assert.ok(mesh.visible && p.array.every(Number.isFinite))
  const approaching = p.array.slice()
  const day = mesh.material.color.getHex()
  update(7, 242)
  for (let i = 0; i < p.count; i++) {
    assert.ok(p.getY(i) > approaching[i * 3 + 1])
    assert.ok(Math.abs(p.getZ(i) + anchor.s) < 2 * anchor.spread)
  }
  update(8, 252)
  update(7, 190, true)
  assert.deepEqual(p.array, approaching)
  assert.notEqual(mesh.material.color.getHex(), day)
  reduced.matches = true
  update(7, 208)
  const quiet = p.array.slice()
  update(12, 235)
  assert.deepEqual(p.array, quiet)
  assert.equal(mesh.material.color.getHex(), day)
  dispose()
  assert.equal(scene.children.length, 0)
})
