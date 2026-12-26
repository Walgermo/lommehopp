import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Matrix4, Scene, Vector3 } from 'three/webgpu'
import { lowBranches } from '../src/twigs.js'

test('Detached shoots leave the hinge continuously and spin about a falling midpoint', () => {
  for (const side of [-1, 1]) {
    const scene = new Scene()
    const shoot = { id: 0, x: -side * 3, y: 3, s: 12, ty: 2, length: 2.8, root: 0.4, side }
    const draw = lowBranches(scene, true, { shoots: [shoot], height: () => 0 })
    const brushes = [{ id: 0, tick: 0, speed: 20, broken: true, force: 1 }]
    const pose = (age, x = 0.595) => {
      draw({ tick: 0, s: 12, brushes }, age)
      const matrix = new Matrix4()
      scene.children[1].getMatrixAt(0, matrix)
      return new Vector3(x, 0, 0).applyMatrix4(matrix)
    }
    for (const x of [0.19, 1]) {
      assert.ok(pose(0.075999, x).distanceTo(pose(0.076001, x)) < 0.0001)
    }
    const centre = pose(0.2)
    const acceleration = (pose(0.3).y + pose(0.1).y - 2 * centre.y) / 0.01
    assert.ok(Math.abs(acceleration + 9.81) < 0.001)
    assert.deepEqual(pose(0.2), centre)
    assert.ok(Math.abs(pose(2).y - 0.058) < 1e-5)
  }
})
