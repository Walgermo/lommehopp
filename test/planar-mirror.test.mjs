import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three/webgpu'
import {
  makePlanarMirrorPass,
  planarMirrorStats,
  resetPlanarMirrorStats,
  mirrorsDisabled,
} from '../src/gpu/planar-mirror.js'

function mockRenderer() {
  let target = null
  let planes = []
  return {
    shadowMap: { autoUpdate: true },
    getRenderTarget: () => target,
    setRenderTarget: (next) => {
      target = next
    },
    get clippingPlanes() {
      return planes
    },
    set clippingPlanes(next) {
      planes = next
    },
    renderCalls: 0,
    render() {
      this.renderCalls++
    },
  }
}

test('mirrorsDisabled defaults to false outside a browser query', () => {
  assert.equal(mirrorsDisabled(), false)
})

test('planar mirror skips zero weight and throttles captures', () => {
  resetPlanarMirrorStats()
  const scene = new T.Scene()
  const renderer = mockRenderer()
  const camera = new T.PerspectiveCamera(50, 16 / 9, 0.1, 100)
  camera.position.set(0, 4, 8)
  camera.updateMatrixWorld()
  const pass = makePlanarMirrorPass({
    scene,
    getHide: () => [],
    getInterval: () => 0.05,
    getLimit: () => 320,
  })
  const projectionMatrix = new T.Matrix4()
  const textureUniform = { value: null }

  assert.equal(
    pass.update(renderer, camera, 1, { weight: 0, projectionMatrix, textureUniform }),
    false,
  )
  assert.equal(planarMirrorStats.skippedWeight, 1)
  assert.equal(renderer.renderCalls, 0)

  assert.equal(
    pass.update(renderer, camera, 1.0, { weight: 1, projectionMatrix, textureUniform }),
    true,
  )
  assert.equal(planarMirrorStats.renders, 1)
  assert.equal(renderer.renderCalls, 1)
  assert.ok(textureUniform.value)

  assert.equal(
    pass.update(renderer, camera, 1.02, { weight: 1, projectionMatrix, textureUniform }),
    false,
  )
  assert.equal(planarMirrorStats.skippedThrottle, 1)
  assert.equal(renderer.renderCalls, 1)

  assert.equal(
    pass.update(renderer, camera, 1.06, { weight: 1, projectionMatrix, textureUniform }),
    true,
  )
  assert.equal(planarMirrorStats.renders, 2)
  assert.equal(renderer.renderCalls, 2)

  pass.reset()
  assert.equal(
    pass.update(renderer, camera, 1.07, { weight: 1, projectionMatrix, textureUniform }),
    true,
  )
  assert.equal(planarMirrorStats.renders, 3)
  pass.dispose()
})

test('planar mirror re-captures when the camera object changes (split-screen)', () => {
  resetPlanarMirrorStats()
  const scene = new T.Scene()
  const renderer = mockRenderer()
  const left = new T.PerspectiveCamera(50, 1, 0.1, 100)
  const right = new T.PerspectiveCamera(50, 1, 0.1, 100)
  left.updateMatrixWorld()
  right.updateMatrixWorld()
  const pass = makePlanarMirrorPass({
    scene,
    getHide: () => [],
    getInterval: () => 0.05,
    getLimit: () => 64,
  })
  const projectionMatrix = new T.Matrix4()
  const textureUniform = { value: null }
  assert.equal(pass.update(renderer, left, 1.0, { weight: 1, projectionMatrix, textureUniform }), true)
  assert.equal(pass.update(renderer, left, 1.02, { weight: 1, projectionMatrix, textureUniform }), false)
  assert.equal(planarMirrorStats.skippedThrottle, 1)
  // Other viewport at the same time must not reuse the first camera's capture.
  assert.equal(pass.update(renderer, right, 1.02, { weight: 1, projectionMatrix, textureUniform }), true)
  assert.equal(planarMirrorStats.renders, 2)
  pass.dispose()
})

test('planar mirror hides listed objects for the capture only', () => {
  resetPlanarMirrorStats()
  const scene = new T.Scene()
  const decoy = new T.Object3D()
  decoy.visible = true
  scene.add(decoy)
  let sawHidden = false
  const renderer = mockRenderer()
  renderer.render = () => {
    sawHidden = decoy.visible === false
    renderer.renderCalls++
  }
  const camera = new T.PerspectiveCamera(50, 1, 0.1, 100)
  camera.updateMatrixWorld()
  const pass = makePlanarMirrorPass({
    scene,
    getHide: () => [decoy],
    getInterval: () => 0,
    getLimit: () => 64,
  })
  pass.update(renderer, camera, 0, {
    weight: 1,
    projectionMatrix: new T.Matrix4(),
    textureUniform: { value: null },
  })
  assert.equal(sawHidden, true)
  assert.equal(decoy.visible, true)
  pass.dispose()
})

test('planar mirror clips WebGPU captures with ClippingGroup and restores the scene', () => {
  resetPlanarMirrorStats()
  const scene = new T.Scene()
  const decoy = new T.Object3D()
  scene.add(decoy)
  const renderer = mockRenderer()
  renderer.isWebGPURenderer = true
  renderer.backend = { isWebGPUBackend: true }
  let parentDuringCapture = null
  let planesDuringCapture = null
  renderer.render = (renderedScene) => {
    parentDuringCapture = decoy.parent
    planesDuringCapture = parentDuringCapture?.clippingPlanes ?? null
    renderer.renderCalls++
    assert.equal(renderedScene, scene)
  }
  const camera = new T.PerspectiveCamera(50, 1, 0.1, 100)
  camera.updateMatrixWorld()
  const pass = makePlanarMirrorPass({
    scene,
    getHide: () => [],
    getInterval: () => 0,
    getLimit: () => 64,
  })
  pass.update(renderer, camera, 0, {
    weight: 1,
    projectionMatrix: new T.Matrix4(),
    textureUniform: { value: null },
  })
  assert.equal(parentDuringCapture?.isClippingGroup, true)
  assert.equal(planesDuringCapture?.length, 1)
  assert.equal(decoy.parent, scene)
  assert.equal(scene.children.includes(decoy), true)
  assert.equal(
    scene.children.some((child) => child.isClippingGroup),
    false,
  )
  pass.dispose()
})

test('planar mirror keeps the reflected camera below the water plane', () => {
  resetPlanarMirrorStats()
  const scene = new T.Scene()
  const renderer = mockRenderer()
  let mirrorCamera = null
  renderer.render = (_scene, camera) => {
    mirrorCamera = camera
    renderer.renderCalls++
  }
  const camera = new T.PerspectiveCamera(50, 1, 0.1, 100)
  camera.position.set(0, 4, 8)
  camera.lookAt(0, 0, 0)
  camera.updateMatrixWorld()
  const pass = makePlanarMirrorPass({
    scene,
    getHide: () => [],
    getInterval: () => 0,
    getLimit: () => 64,
    trueMirror: true,
  })
  pass.update(renderer, camera, 0, {
    weight: 1,
    projectionMatrix: new T.Matrix4(),
    textureUniform: { value: null },
  })
  assert.ok(mirrorCamera)
  assert.ok(mirrorCamera.matrixWorld.elements[13] < 0)
  assert.ok(mirrorCamera.matrixWorld.determinant() < 0)
  assert.equal(mirrorCamera.matrixWorldAutoUpdate, false)
  assert.equal(mirrorCamera.matrixAutoUpdate, false)
  const onPlane = new T.Vector3(0.4, 0, -6)
  const mainNdc = onPlane.clone().project(camera)
  const mirrorNdc = onPlane.clone().project(mirrorCamera)
  assert.ok(Math.abs(mainNdc.x - mirrorNdc.x) < 1e-5)
  assert.ok(Math.abs(mainNdc.y - mirrorNdc.y) < 1e-5)
  pass.dispose()
})
