import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three/webgpu'
import { EDGE, hill, profile } from '../src/jump.js'
import { stadium } from '../src/stadium.js'

function buildStadium(t) {
  const ctx = { fillRect() {}, save() {}, translate() {}, rotate() {}, fillText() {}, restore() {} }
  const canvas = { getContext: () => ctx }
  globalThis.document = { createElement: () => canvas }
  t.after(() => { delete globalThis.document })
  const scene = new T.Scene()
  stadium(scene)
  scene.updateMatrixWorld()
  return { scene, canvas }
}

test('The shovel blocks oblique sightlines through both outer ribs', (t) => {
  const { scene } = buildStadium(t)
  // Aim across the outer folds, 16 cm up the scoop. The old seams
  // looked solid head on but opened onto bright snow at chase angles.
  const ray = new T.Raycaster()
  ray.far = 0.4
  for (const side of [-1, 1]) {
    ray.ray.direction.set(side, 0, -1).normalize()
    for (const dx of [-0.01, 0, 0.01]) {
      ray.ray.origin.set(-5.3 + side * (1.482 + dx), hill(-5.3, 13.8) + 1.42, -13.8 + 0.52)
      ray.ray.origin.addScaledVector(ray.ray.direction, -0.2)
      assert.ok(ray.intersectObjects(scene.children).length, 'gap on side ' + side)
    }
  }
})

test('The entire distance label sits in front of its support and below the snow cap', (t) => {
  const { scene, canvas } = buildStadium(t)
  const ray = new T.Raycaster(new T.Vector3(), new T.Vector3(0, 0, -1), 0, 2)
  for (let j = 1; j <= 8; j++) {
    const s = EDGE + 6.25 * j
    for (const dx of [-0.58, 0, 0.58]) {
      for (const height of [0.92, 1.15, 1.68]) {
        ray.ray.origin.set(-4.38 + dx, profile(s) + height, -s + 1)
        const [front] = ray.intersectObjects(scene.children)
        assert.equal(front.object.material.map?.image, canvas, `obscured ${j / 2} m board`)
      }
    }
  }
})

test('the jumper and marker board see the actual snow slope in world coordinates', async () => {
  const { slopeMap } = await import('../src/gi/stadium-light.js')
  const { grade } = await import('../src/jump.js')
  const { GI_CAPTURE_BOOKMARKS } = await import('../src/gi/capture-bookmarks.js')
  for (const { eye, id } of GI_CAPTURE_BOOKMARKS)
    assert.ok(eye[1] > hill(eye[0], -eye[2]), id + ' camera is above the snow')
  const map = slopeMap(hill)
  const { data, width } = map.image
  for (const s of [6, 19, 32.5, 75]) {
    const offset = ((s + 8) * 2 * width + 20) * 4
    const normal = new T.Vector3().fromArray(data, offset).subScalar(128).normalize()
    const expected = new T.Vector3(0, 1, grade(s)).normalize()
    assert.ok(normal.distanceTo(expected) < 0.015, 'slope at s=' + s)
  }
  map.dispose()
})
