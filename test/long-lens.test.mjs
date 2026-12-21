import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Vector3 } from 'three'
import { clearTerrain, longField, longLens, longReach } from '../src/long-lens.js'

function shot({ fov = 70, eye = [1.2, 3.4, 4.5], target = [0.4, 1, -8], roll = 0.05, offset } = {}) {
  const camera = new PerspectiveCamera(fov, 16 / 9, 0.08, 5700)
  camera.position.set(...eye)
  camera.lookAt(...target)
  camera.rotateZ(roll)
  if (offset) camera.setViewOffset(1440, 810, ...offset, 1440, 810)
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()
  return camera
}
const toy = new Vector3(0, 0.7, 0)
const film = (camera, p) => p.clone().project(camera)

test('the chase field becomes a long lens and still opens with speed', () => {
  assert.ok(longField(70) < 45 && longField(70) > 40)
  assert.ok(longField(82) > longField(66))
  assert.equal(longField(36), 36)
  assert.equal(longReach(36), 1)
  assert.equal(longReach(110), 1.8)
})

test('the toy keeps its place and size while the lens moves back', () => {
  for (const options of [{}, { offset: [180, -60] }, { roll: -0.2, fov: 62 }, { eye: [-4, 2, 3] }]) {
    const camera = shot(options)
    const before = film(camera, toy)
    const top = film(camera, toy.clone().setY(1.5)).distanceTo(before.clone())
    const distance = camera.position.distanceTo(toy)
    const factor = longLens(camera, toy)
    assert.ok(factor > 1.3)
    assert.ok(Math.abs(camera.position.distanceTo(toy) / distance - factor) < 1e-6)
    const after = film(camera, toy)
    assert.ok(Math.hypot(after.x - before.x, after.y - before.y) < 2e-3)
    const size = film(camera, toy.clone().setY(1.5)).distanceTo(after)
    // The near half of the toy loses its wide-angle bulge, nothing more.
    assert.ok(size / top > 0.87 && size / top < 1.01)
  }
})

test('scenery behind the toy grows in the picture', () => {
  const camera = shot()
  const span = () => film(camera, new Vector3(-5, 0, -60)).distanceTo(film(camera, new Vector3(5, 0, -60)))
  const before = span()
  longLens(camera, toy)
  assert.ok(span() > before * 1.35)
})

test('a reach of one, or a subject behind the lens, leaves the shot alone', () => {
  const camera = shot()
  const before = camera.matrixWorld.clone()
  assert.equal(longLens(camera, toy, { reach: 1 }), 1)
  assert.equal(longLens(camera, new Vector3(1.2, 3.4, 40)), 1)
  camera.updateMatrixWorld()
  assert.deepEqual(camera.matrixWorld.elements, before.elements)
  assert.equal(camera.fov, 70)
})

test('the moved lens clears a ridge behind it and keeps the sightline open', () => {
  // A bank that only the longer distance reaches.
  const height = (x, s) => Math.max(0, -s - 4.5) * 2.2
  const camera = shot()
  const before = film(camera, toy)
  longLens(camera, toy, { clear: clearTerrain(height, 1.1) })
  const eye = camera.position
  assert.ok(eye.y >= height(eye.x, -eye.z) + 1.09)
  for (let u = 0.05; u < 1; u += 0.05) {
    const p = toy.clone().lerp(eye, u)
    assert.ok(p.y > height(p.x, -p.z), `blocked at ${u}`)
  }
  const after = film(camera, toy)
  assert.ok(Math.hypot(after.x - before.x, after.y - before.y) < 0.01)
})
