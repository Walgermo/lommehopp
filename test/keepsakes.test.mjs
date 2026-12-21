import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three/webgpu'
import { keepsakes, layout } from '../src/keepsakes.js'
import { jumpField } from '../src/jump.js'
import { raceTerrain } from '../src/finish.js'
import { METRE } from '../src/physics.js'
import { rattle } from '../src/ski-motion.js'

test('Dropped keepsakes lie on the snow, sheltered by a tree, at their real size', () => {
  for (const terrain of [raceTerrain, jumpField]) {
    const scene = new T.Scene()
    keepsakes(scene, terrain)(0)
    const places = layout(terrain)
    assert.ok(places.length >= 3)
    assert.equal(scene.children.length, places.length)
    for (const [i, { kind, x, s }] of places.entries()) {
      if (!terrain.jump)
        assert.ok(
          terrain.obstacles.some(([u, v, type, r]) => type === 'pine' && Math.hypot(u - x, v - s) < r + 1.2),
          `${kind} at ${s} lies in the open`,
        )
      else assert.ok(Math.abs(x) > 2.5, `${kind} lies in the inrun`)
      const mesh = scene.children[i]
      assert.ok(Math.abs(mesh.position.y - terrain.height(x, s)) < 0.03)
      mesh.geometry.computeBoundingBox()
      const size = mesh.geometry.boundingBox.getSize(new T.Vector3())
      const longest = Math.max(size.x, size.y, size.z) * METRE * 100
      assert.ok(longest > 1.5 && longest < 19, `${kind} is ${longest} cm`)
    }
  }
})

test('The loose ski rattles by under two millimetres and rests at walking pace', () => {
  for (let t = 0; t < 2; t += 0.013) {
    const move = rattle(t, 30)
    assert.ok(move.lift >= 0 && move.lift * METRE < 0.002)
    assert.ok(Math.abs(move.pitch) < 0.01 && Math.abs(move.roll) < 0.01 && Math.abs(move.body) < 0.06)
    assert.deepEqual(rattle(t, 30), move)
  }
  assert.equal(Math.abs(rattle(1, 1).lift), 0)
  assert.ok(rattle(1, 30, 0.1).lift < rattle(1, 30).lift)
})
