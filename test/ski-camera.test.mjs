import assert from 'node:assert/strict'
import test from 'node:test'
import { PerspectiveCamera, Vector3 } from 'three'
import { storage } from '../src/storage.js'
import { cycleCamera, readCamera, skiView } from '../src/ski-camera.js'

test('Oversikt is the default when the saved camera is missing or invalid', () => {
  assert.equal(readCamera(), 'wide')
  assert.equal(storage.getItem('camera'), null)
  storage.setItem('camera', 'invalid')
  assert.equal(readCamera(), 'wide')
})

test('C keeps a saved camera and cycles through all three views', () => {
  storage.setItem('camera', 'near')
  assert.equal(readCamera(), 'near')
  for (const mode of ['wide', 'first', 'near']) {
    assert.equal(cycleCamera(readCamera()), mode)
    assert.equal(readCamera(), mode)
  }
})

test('Ski tip stays in the lower frame on a downhill slope, without banking under reduced motion', () => {
  for (const aspect of [0.48, 0.9, 1.78, 2.4]) {
    const cam = new PerspectiveCamera(55, aspect, 0.08, 5700)
    const pitch = -0.5
    skiView(cam, 0, 0, 0, 0, pitch, pitch, 0, 1, 1, true)
    cam.updateProjectionMatrix()
    cam.updateMatrixWorld()
    const tip = new Vector3(0, 0.18, -1.62).applyAxisAngle(new Vector3(1, 0, 0), pitch).project(cam)
    assert.ok(tip.y > -1 && tip.y < -0.4)
    assert.equal(cam.rotation.z, 0)
    const fov = cam.fov
    skiView(cam, 0, 0, 0, 0, pitch, pitch, 0, 0, 0, true)
    assert.equal(fov, cam.fov)
  }
})
