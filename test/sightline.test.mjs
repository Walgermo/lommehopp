import test from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Object3D, Sphere, Vector3 } from 'three/webgpu'
import { sightline } from '../src/krasj/sightline.js'

test('the depth override includes the body, board and rim, and rejects distant or lateral props', () => {
  const camera = new PerspectiveCamera()
  const toy = new Object3D()
  const line = sightline()
  const head = new Vector3(0, 1.5, 0)
  const boots = new Vector3()
  const tips = [new Vector3(-1, 0, 0), new Vector3(1.5, 0, 0)]
  for (const yaw of [0, 1.2, -2.5]) {
    camera.position.set(-12, 3, 1)
    camera.rotation.y = yaw
    camera.updateMatrixWorld()
    toy.position.copy(camera.localToWorld(new Vector3(0, 0, -4)))
    toy.quaternion.copy(camera.quaternion)
    line.update(camera, toy, head, boots, tips)
    const hit = (x, y, z, r = 0.01) =>
      line.intersects(new Sphere(camera.localToWorld(new Vector3(x, y, -z)), r))
    assert.ok(hit(0, 1.91, 4))
    assert.ok(hit(0, 0.25, 1))
    assert.ok(hit(1.5, 0, 4))
    assert.ok(hit(-1, 0, 4))
    assert.ok(hit(0, 0, 4.8, 0.3))
    assert.ok(!hit(0, 0, 4.8))
    assert.ok(!hit(-2, 0, 3))
    assert.ok(!hit(2, 0, 3))
    assert.ok(!hit(0, -1, 3))
  }
})
