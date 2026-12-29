import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three/webgpu'
import { towPose } from '../src/campaign/tow.js'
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

test('The tow follows a turn, pivots on the bridge, and resets on retry', () => {
  const pose = towPose()
  const r = { x: 24, z: 72, dir: 0, section: 1, tick: 0 }
  const start = pose(r)
  let prev = start
  for (let i = 1; i <= 420; i++) {
    r.dir = i < 253 ? 2 : 3
    r.tick = i
    r.z += r.dir === 2 ? -0.05 : 0.05
    const next = pose(r)
    assert.ok(Math.hypot(next.rearX - prev.rearX, next.rearZ - prev.rearZ) < 0.32)
    assert.ok(Math.abs(Math.hypot(next.rearX - next.x, next.rearZ - r.z) - 3.25) < 1e-5)
    if (Math.abs(r.z - 60) < 9) {
      assert.ok(Math.abs(next.x - 24) < 2.2)
      assert.ok(Math.abs(next.rearX - 24) < 1.4)
    }
    assert.deepEqual(pose(r), next)
    prev = next
  }
  assert.deepEqual(pose({ ...r, z: 72, dir: 0, tick: 0 }), start)
})
