import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three/webgpu'
import { landingGap, landingShift } from '../src/park/contact.js'
import { createRun, height, lips, slope, step } from '../src/park/physics.js'
import { skiLift } from '../src/ski-motion.js'

test('the lowest posed point follows the helmet, arm and flexing ski edges in either direction', () => {
  const pivot = new T.Group()
  const ski = new T.Group()
  const deck = new T.Mesh(new T.BoxGeometry(0.36, 0.01, 2.7))
  const head = new T.Mesh(new T.SphereGeometry(0.23, 8, 6))
  const hand = new T.Mesh(new T.BoxGeometry(0.11, 0.15, 0.1))
  const scarf = new T.Mesh(new T.BoxGeometry())
  scarf.name = 'scarf'
  scarf.position.y = -10
  ski.add(deck)
  pivot.add(ski, head, hand, scarf)
  head.position.set(0, 0.67, -0.48)
  ski.position.y = -0.81
  const bodies = [deck, head, hand]
  for (const body of bodies) body.geometry.computeBoundingSphere()
  const supports = new Set()
  const s = 80
  function sample(angle) {
    pivot.position.set(0, height(s) + 0.8, -s)
    pivot.rotation.set(angle, angle / 5, 0.65 * Math.sin(angle))
    hand.position.set(0.5, Math.sin(angle), -0.2)
    const gap = landingGap(pivot, ski, s, 0.67)
    let minimum = Infinity
    for (const body of bodies) {
      const points = body.geometry.attributes.position
      for (let i = 0; i < points.count; i++) {
        const point = new T.Vector3().fromBufferAttribute(points, i)
        if (body === deck) point.y += 0.67 * skiLift(point.z)
        body.localToWorld(point)
        const clearance = point.y - height(-point.z)
        if (clearance < minimum) {
          minimum = clearance
          if (Math.abs(clearance - gap) < 1e-9) supports.add(body)
        }
      }
    }
    assert.ok(Math.abs(minimum + landingShift(gap, 0, 0.5)) < 1e-9)
    return gap
  }
  const angles = Array.from({ length: 81 }, (_, i) => i * 0.08)
  const forward = angles.map(sample)
  assert.equal(supports.size, bodies.length)
  assert.deepEqual(angles.reverse().map(sample), forward.reverse())
})

test('descent, impact and recovery do not pop at either end of the contact interval', () => {
  const epsilon = 1e-6
  for (const gap of [-0.18, 0, 0.72]) {
    assert.ok(Math.abs(landingShift(gap, epsilon, 0) + gap) < 2 * epsilon)
    assert.ok(Math.abs(landingShift(gap, 0, 0.08 - epsilon) + gap) < epsilon)
  }
  assert.ok(Math.abs(landingShift(2, 1.6 - epsilon, 0)) < epsilon)
  assert.ok(Math.abs(landingShift(0.01, 0, epsilon)) < epsilon)
})

test('all three landings have planar snow under the full rider, with or without a pop', () => {
  for (const pop of [false, true]) {
    const r = createRun()
    while (!r.done) {
      const distance = lips[r.results.length] - r.s
      step(r, pop && distance < 0.2 ? 16 : 0)
      if (!(r.air && r.air < 1.6 && r.flight > 1.25) && !(r.landedAt > 0 && r.tick - r.landedAt <= 132)) continue
      for (const offset of [-2.5, 2.5]) {
        assert.ok(Math.abs(height(r.s + offset) - height(r.s) - slope(r.s) * offset) < 1e-9)
      }
    }
  }
})
