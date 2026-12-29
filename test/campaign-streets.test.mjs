import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three/webgpu'
import { blocks, deliveryRadius } from '../src/campaign/rounds.js'
import { streets } from '../src/campaign/village-snow.js'

test('The riverbed stays below the waterline and snowbanks clear the whole delivery ring', () => {
  const town = new T.Group()
  streets(town, 1)
  town.updateMatrixWorld()
  const ray = new T.Raycaster(new T.Vector3(), new T.Vector3(0, -1, 0))
  function height(x, z) {
    ray.ray.origin.set(x, 5, z)
    return ray.intersectObjects(town.children)[0].point.y
  }
  for (let col = 0; col <= 5; col++) {
    const x = col * blocks
    assert.ok(height(x, 2.5 * blocks) < -1)
    for (const row of [2, 3]) {
      for (let i = 0; i < 32; i++) {
        const angle = (i * Math.PI) / 16
        const y = height(
          x + deliveryRadius * Math.sin(angle),
          row * blocks + deliveryRadius * Math.cos(angle),
        )
        assert.ok(Math.abs(y) < 0.05)
      }
    }
  }
})
