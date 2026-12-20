import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three/webgpu'
import { createWater } from '../src/rush/water.js'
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

test('a reused capture restores both shared shader inputs and respects aspect changes', () => {
  const renderer = mockRenderer()
  const camera = new T.PerspectiveCamera(56, 1, 0.08, 6600)
  camera.position.set(2, 5, 8)
  const pass = makePlanarMirrorPass({
    scene: new T.Scene(),
    getInterval: () => 0.033,
    getLimit: () => 320,
  })
  const bind = { weight: 1, projectionMatrix: new T.Matrix4(), textureUniform: { value: null } }
  assert.ok(pass.update(renderer, camera, 0, bind))
  const captured = bind.projectionMatrix.clone()
  camera.position.x += 0.2
  bind.projectionMatrix.identity()
  bind.textureUniform.value = null
  assert.equal(pass.update(renderer, camera, 0.01, bind), false)
  assert.equal(bind.textureUniform.value, pass.target.texture)
  assert.ok(bind.projectionMatrix.equals(captured))
  camera.aspect = 2
  camera.updateProjectionMatrix()
  assert.ok(pass.update(renderer, camera, 0.02, bind))
  assert.equal(pass.target.height, 160)
  pass.dispose()
})

test('Fjordrush split views throttle independently and release both reflection targets', () => {
  const renderer = mockRenderer()
  const targets = new Map()
  let disposed = 0
  renderer.render = () => {
    const target = renderer.getRenderTarget()
    if (!targets.has(target)) target.addEventListener('dispose', () => disposed++)
    targets.set(target, (targets.get(target) ?? 0) + 1)
  }
  const previous = globalThis.matchMedia
  globalThis.matchMedia = () => ({ matches: false })
  try {
    const course = { length: 1050, iceEdge: () => 1051 }
    const water = createWater(new T.Scene(), course, new T.Vector3(0, 1, 0))
    const left = new T.PerspectiveCamera(56, 8 / 9)
    const right = left.clone()
    left.position.y = 6
    right.position.y = 12
    resetPlanarMirrorStats()
    for (let i = 0; i <= 60; i++) {
      water.update([], i / 60, renderer, left)
      water.update([], i / 60, renderer, right)
      // Both targets initialise on frame zero. Then only one refresh per frame.
      assert.equal(planarMirrorStats.renders, 2 + i)
    }
    assert.deepEqual([...targets.values()], [31, 31])
    assert.ok([...targets.keys()][0].height > [...targets.keys()][1].height)
    assert.equal(planarMirrorStats.resizes, 0)
    assert.equal(disposed, 0)
    water.releaseMirrors()
    assert.equal(disposed, 2)
    water.update([], 2, renderer, left)
    assert.equal(planarMirrorStats.renders, 63)
    water.dispose()
    assert.equal(disposed, 3)
  } finally {
    if (previous === undefined) delete globalThis.matchMedia
    else globalThis.matchMedia = previous
  }
})

test('mirror resizing ignores bobbing and follows sustained changes in height', () => {
  const renderer = mockRenderer()
  const camera = new T.PerspectiveCamera()
  let limit = 320
  const pass = makePlanarMirrorPass({
    scene: new T.Scene(),
    getInterval: () => 0,
    getLimit: () => limit,
    sizeStep: 32,
  })
  const bind = { weight: 1, projectionMatrix: new T.Matrix4() }
  for (limit of [320, 335, 337, 345, 342, 346]) {
    pass.update(renderer, camera, 0, bind)
    assert.equal(pass.target.width, 320)
  }
  limit = 347
  pass.update(renderer, camera, 0, bind)
  assert.equal(pass.target.width, 352)
  pass.dispose()
})

test('planar mirror restores a throttled viewport after capturing its neighbour', () => {
  resetPlanarMirrorStats()
  const scene = new T.Scene()
  const renderer = mockRenderer()
  const left = new T.PerspectiveCamera(50, 1, 0.1, 100)
  const right = new T.PerspectiveCamera(50, 1, 0.1, 100)
  right.position.x = 6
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
  const first = textureUniform.value
  const matrix = projectionMatrix.clone()
  assert.equal(pass.update(renderer, right, 1.02, { weight: 1, projectionMatrix, textureUniform }), true)
  assert.notEqual(textureUniform.value, first)
  assert.ok(!projectionMatrix.equals(matrix))
  assert.equal(pass.update(renderer, left, 1.03, { weight: 1, projectionMatrix, textureUniform }), false)
  assert.equal(textureUniform.value, first)
  assert.ok(projectionMatrix.equals(matrix))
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

function projectedSignedArea(camera, a, b, c) {
  const pa = a.clone().project(camera)
  const pb = b.clone().project(camera)
  const pc = c.clone().project(camera)
  return (pb.x - pa.x) * (pc.y - pa.y) - (pc.x - pa.x) * (pb.y - pa.y)
}

function captureCullsTriangle(side, signedArea) {
  if (side === T.DoubleSide) return false
  if (side === T.FrontSide) return signedArea <= 0
  if (side === T.BackSide) return signedArea >= 0
  const exhaustive = side
  throw new Error(`Unhandled material side ${exhaustive}`)
}

test('pond mirror capture keeps the bank heightfield front face', () => {
  resetPlanarMirrorStats()
  const scene = new T.Scene()
  // Bank triangle above the water, counter-clockwise when seen from above.
  const bank = [
    new T.Vector3(8, 2.4, -6),
    new T.Vector3(11, 2.4, -6),
    new T.Vector3(9.5, 3.1, -9),
  ]
  const geometry = new T.BufferGeometry().setFromPoints(bank)
  const snow = new T.MeshPhongNodeMaterial({ side: T.FrontSide })
  const mound = new T.Mesh(geometry, snow)
  mound.name = 'pondSnow'
  scene.add(mound)

  const renderer = mockRenderer()
  let mirrorCamera = null
  let sideDuringCapture = null
  renderer.render = (_scene, camera) => {
    mirrorCamera = camera
    sideDuringCapture = mound.material.side
    renderer.renderCalls++
  }
  const camera = new T.PerspectiveCamera(50, 16 / 9, 0.1, 200)
  camera.position.set(0, 19.5, 18)
  camera.lookAt(0, 0, -8)
  camera.updateMatrixWorld()

  const mainArea = projectedSignedArea(camera, bank[0], bank[1], bank[2])
  assert.ok(mainArea > 0)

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
  assert.ok(mirrorCamera.matrixWorld.determinant() < 0)
  const mirrorArea = projectedSignedArea(mirrorCamera, bank[0], bank[1], bank[2])
  assert.ok(mirrorArea > 0)
  assert.equal(sideDuringCapture, T.DoubleSide)
  assert.equal(captureCullsTriangle(sideDuringCapture, mirrorArea), false)
  assert.equal(captureCullsTriangle(T.BackSide, mirrorArea), true)
  assert.equal(mound.material, snow)
  assert.equal(snow.side, T.FrontSide)
  pass.dispose()
  geometry.dispose()
  snow.dispose()
})

test('fjordrush mirror capture leaves FrontSide materials on the live scene graph', () => {
  resetPlanarMirrorStats()
  const scene = new T.Scene()
  const snow = new T.MeshPhongNodeMaterial({ side: T.FrontSide })
  const mound = new T.Mesh(new T.BufferGeometry(), snow)
  scene.add(mound)
  const renderer = mockRenderer()
  let sideDuringCapture = null
  let materialDuringCapture = null
  renderer.render = () => {
    sideDuringCapture = mound.material.side
    materialDuringCapture = mound.material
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
  })
  pass.update(renderer, camera, 0, {
    weight: 1,
    projectionMatrix: new T.Matrix4(),
    textureUniform: { value: null },
  })
  assert.equal(sideDuringCapture, T.FrontSide)
  assert.equal(materialDuringCapture, snow)
  assert.equal(mound.material, snow)
  pass.dispose()
  snow.dispose()
  mound.geometry.dispose()
})

test('fjordrush mirror capture still uses the X-flipped camera', () => {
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
  })
  pass.update(renderer, camera, 0, {
    weight: 1,
    projectionMatrix: new T.Matrix4(),
    textureUniform: { value: null },
  })
  assert.ok(mirrorCamera)
  assert.ok(mirrorCamera.matrixWorld.determinant() > 0)
  const flippedX = camera.matrixWorld.elements[0] * -1
  assert.ok(Math.abs(mirrorCamera.matrixWorld.elements[0] - flippedX) < 1e-6)
  pass.dispose()
})

test('clipped mirror has its own render cache entry and releases the draw hook even on errors', () => {
  const scene = new T.Scene()
  const camera = new T.PerspectiveCamera()
  camera.position.set(0, 4, 8)
  const pass = makePlanarMirrorPass({ scene, getLimit: () => 320, getInterval: () => 0 })
  const renderer = mockRenderer()
  let hook = null
  let cacheKey
  renderer.getRenderObjectFunction = () => hook
  renderer.setRenderObjectFunction = (fn) => { hook = fn }
  renderer.renderObject = (...args) => { cacheKey = args.at(-1) }
  renderer.render = () => hook.call(renderer, null, scene, camera)
  const draw = (t) => pass.update(renderer, camera, t, { weight: 1, projectionMatrix: new T.Matrix4() })
  draw(1)
  assert.equal(cacheKey, 'planarMirror')
  assert.equal(hook, null)
  renderer.render = () => { throw Error('mirror failed') }
  assert.throws(() => draw(2), /mirror failed/)
  assert.equal(hook, null)
  const external = () => {}
  hook = external
  renderer.render = () => assert.equal(hook, external)
  draw(3)
  assert.equal(hook, external)
  pass.dispose()
})
