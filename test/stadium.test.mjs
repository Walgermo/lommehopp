import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three/webgpu'
import { EDGE, profile } from '../src/jump.js'
import { stadium } from '../src/stadium.js'

test('The entire distance label sits in front of its support and below the snow cap', (t) => {
  const ctx = { fillRect() {}, save() {}, translate() {}, rotate() {}, fillText() {}, restore() {} }
  const canvas = { getContext: () => ctx }
  globalThis.document = { createElement: () => canvas }
  t.after(() => { delete globalThis.document })
  const scene = new T.Scene()
  stadium(scene)
  scene.updateMatrixWorld()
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
