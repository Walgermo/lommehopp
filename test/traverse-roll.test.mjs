import assert from 'node:assert/strict'
import test from 'node:test'
import { Euler, Vector3 } from 'three'
import { traverseRoll } from '../src/ski-motion.js'

test('a neutral ski lies on the tangent plane and retains either loaded edge through a turn', () => {
  for (const yaw of [-0.58, 0, 0.58]) {
    for (const x of [-0.14, 0, 0.14]) {
      const s = -0.55
      const pitch = Math.atan(x * Math.sin(yaw) + s * Math.cos(yaw))
      const normal = new Vector3(-x, 1, s).normalize()
      const correction = traverseRoll(yaw, pitch, 0, x, s)
      for (const lean of [-0.065, 0, 0.065]) {
        const roll = Math.atan(x) + lean + correction
        const edge = new Vector3(0.2, 0, 0).applyEuler(new Euler(pitch, -yaw, roll, 'YXZ'))
        assert.ok(Math.abs(normal.dot(edge) - 0.2 * Math.sin(lean)) < 1e-8)
      }
    }
  }
})

test('the bank correction is bounded on steep faces and blends out continuously in flight', () => {
  const roll = (height) => traverseRoll(1, -0.6, height, -0.86, -2.85)
  assert.equal(roll(0), 0.38)
  assert.ok(roll(0) - roll(0.0001) < 1e-7)
  assert.ok(roll(0.55) > 0 && roll(0.55) < roll(0))
  assert.ok(roll(1.0999) < 1e-7)
  assert.equal(roll(1.1), 0)
  assert.equal(roll(4), 0)
  assert.equal(traverseRoll(0, -0.5, 0, 0, -0.6), 0)
})

test('crossing the roll cap in either direction is continuous and independent of prior draws', () => {
  const yaw = 0.8
  const slope = -Math.tan(0.38) / Math.sin(yaw)
  const sample = (step) => traverseRoll(yaw, 0, 0, 0, slope + step)
  const forward = [-1e-5, 0, 1e-5].map(sample)
  assert.deepEqual([1e-5, 0, -1e-5].map(sample).reverse(), forward)
  assert.equal(forward[0], 0.38)
  assert.ok(forward[2] < 0.38 && forward[0] - forward[2] < 1e-5)
})

test('a loaded turn retains its bank at impact, then hands off to the fall or runout clock', () => {
  const pose = (age) => traverseRoll(0.8, -0.4, 0, -0.03, -0.52, age)
  const bank = pose()
  assert.ok(bank > 0.3)
  assert.equal(pose(0), bank)
  assert.ok(bank - pose(1e-5) < 1e-7)
  assert.equal(pose(0.06), bank / 2)
  assert.equal(pose(0.12), 0)
  assert.equal(pose(1), 0)
  assert.equal(pose(0), bank)
})
