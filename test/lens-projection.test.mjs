import test from 'node:test'
import assert from 'node:assert/strict'
import { Matrix4, PerspectiveCamera, Vector3, WebGLCoordinateSystem, WebGPUCoordinateSystem } from 'three/webgpu'
import { worldToFilm } from '../src/gpu/lens-projection.js'

for (const coordinateSystem of [WebGPUCoordinateSystem, WebGLCoordinateSystem]) {
  const name = coordinateSystem === WebGPUCoordinateSystem ? 'WebGPU' : 'WebGL'
  test(name + ' film reconstruction preserves near, middle and far points with an offset frustum', () => {
    const camera = new PerspectiveCamera(60, 16 / 9, 0.08, 5700)
    camera.coordinateSystem = coordinateSystem
    camera.position.set(-512, 290, -670)
    camera.lookAt(0, 0, 0)
    camera.updateMatrixWorld()
    for (const reversed of [false, true]) {
      camera._reversedDepth = reversed
      camera.setViewOffset(1280, 720, 80, 0, 640, 720)
      const inverse = worldToFilm(camera, new Matrix4()).invert()
      for (const d of [camera.near, 10, camera.far]) {
        const point = new Vector3(-0.2 * d, 0.18 * d, -d).applyMatrix4(camera.matrixWorld)
        const ndc = point.clone().project(camera)
        const film = new Vector3((1 + ndc.x) * d / 2, (1 - ndc.y) * d / 2, d)
        assert.ok(point.distanceTo(film.applyMatrix4(inverse)) < 1e-8)
      }
    }
  })

  test(name + ' camera pan shifts the previous sample right and up by 6.24 pixels', () => {
    const camera = new PerspectiveCamera(60, 16 / 9, 0.08, 5700)
    camera.coordinateSystem = coordinateSystem
    camera.updateProjectionMatrix()
    camera.position.set(-0.1, -0.1, 0)
    camera.updateMatrixWorld()
    const previous = worldToFilm(camera, new Matrix4())
    camera.position.set(0, 0, 0)
    camera.updateMatrixWorld()
    const back = previous.multiply(worldToFilm(camera, new Matrix4()).invert())
    const then = new Vector3(5, 2.5, 10).applyMatrix4(back)
    assert.ok(Math.abs((then.x / then.z - 0.5) * 1280 - 6.24) < 0.01)
    assert.ok(Math.abs((then.y / then.z - 0.25) * 720 + 6.24) < 0.01)
  })
}
