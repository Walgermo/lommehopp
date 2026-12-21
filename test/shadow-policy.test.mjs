import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three/webgpu'
import { shadowPolicy, drawOutsideLoop, holdLoop, IDLE_REFRESH } from '../src/gpu/shadow-policy.js'

function setup(tier = 1) {
  const scene = new T.Scene()
  const sun = new T.DirectionalLight(0xffffff, 1)
  sun.castShadow = true
  Object.assign(sun.shadow.camera, { left: -38, right: 38, top: 38, bottom: -38 })
  sun.shadow.mapSize.setScalar(2048)
  sun.position.set(10, 20, 0)
  const rider = new T.Mesh(new T.BoxGeometry(), new T.MeshStandardNodeMaterial())
  rider.castShadow = true
  const tree = new T.Mesh(new T.BoxGeometry(), new T.MeshStandardNodeMaterial())
  tree.castShadow = true
  tree.visible = false
  scene.add(sun, sun.target, rider, tree)
  const camera = new T.PerspectiveCamera()
  const policy = shadowPolicy(scene, { tier: () => tier })
  let frameId = 0
  // One animation frame: matrices update, then the scene's onBeforeRender
  // (Three's order), then the shadow pass would consume needsUpdate.
  const frame = (cam = camera, sameFrame = false) => {
    if (!sameFrame) frameId++
    scene.updateMatrixWorld()
    scene.onBeforeRender({ _nodes: { nodeFrame: { frameId } } }, scene, cam, null)
    const updated = sun.shadow.needsUpdate
    sun.shadow.needsUpdate = false
    return updated
  }
  return { scene, sun, rider, tree, camera, policy, frame }
}

test('first frame updates and turns autoUpdate off', () => {
  const { sun, frame } = setup()
  assert.equal(frame(), true)
  assert.equal(sun.shadow.autoUpdate, false)
})

test('a static scene skips until the idle refresh', () => {
  const { frame, policy } = setup(1)
  frame()
  const skipped = []
  for (let i = 0; i < IDLE_REFRESH[1]; i++) skipped.push(frame())
  assert.deepEqual(skipped.slice(0, -1), Array(IDLE_REFRESH[1] - 1).fill(false))
  assert.equal(skipped.at(-1), true, 'refreshes shader-animated casters on the tier cadence')
  assert.ok(policy.stats.skipped >= IDLE_REFRESH[1] - 1)
})

test('a moving rider updates the same frame', () => {
  const { frame, rider } = setup()
  frame()
  frame()
  rider.position.x += 0.01
  assert.equal(frame(), true)
  rider.rotation.y += 0.02
  assert.equal(frame(), true)
  assert.equal(frame(), false)
})

test('sub-texel caster motion waits until it adds up to a quarter texel', () => {
  // 76 m over 2048 texels: a quarter texel is 9.3 mm.
  const { frame, rider } = setup()
  frame()
  frame()
  rider.position.x += 0.004
  assert.equal(frame(), false, 'idle sway below a quarter texel reuses the map')
  rider.rotation.y += 0.003
  assert.equal(frame(), false)
  rider.position.x += 0.004
  assert.equal(frame(), true, 'measured against the last rendered map, so drift accumulates')
  assert.equal(frame(), false)
})

test('a spot light shadow keeps exact caster checks', () => {
  const { frame, rider, scene } = setup()
  const lamp = new T.SpotLight(0xffffff, 1)
  lamp.castShadow = true
  scene.add(lamp, lamp.target)
  frame()
  frame()
  rider.position.x += 0.001
  assert.equal(frame(), true)
})

test('cascaded shadows: the cascade lights follow the policy and the split camera', () => {
  const { frame, sun, rider, camera, policy } = setup()
  // Shape of three's CSMShadowNode: its own lights, fitted to `camera`.
  const cascades = [0, 1].map((i) => {
    const light = new T.DirectionalLight()
    Object.assign(light.shadow.camera, { left: -4 * (i + 1), right: 4 * (i + 1) })
    light.shadow.mapSize.setScalar(1024)
    return light
  })
  sun.shadow.shadowNode = { lights: cascades, camera }
  frame()
  assert.ok(cascades.every((l) => l.shadow.autoUpdate === false && l.shadow.needsUpdate))
  for (const l of cascades) l.shadow.needsUpdate = false
  assert.equal(frame(), false)
  assert.ok(cascades.every((l) => !l.shadow.needsUpdate))
  // Finest texel is now 8 m / 1024: a quarter is 2 mm.
  rider.position.x += 0.004
  assert.equal(frame(), true)
  assert.ok(cascades.every((l) => l.shadow.needsUpdate))
  camera.position.z += 1
  camera.updateMatrixWorld()
  assert.equal(frame(), true, 'a camera move refits the cascades')
  assert.equal(policy.stats.cause, 'light')
})

test('a caster appearing or a new map size updates', () => {
  const { frame, tree, sun } = setup()
  frame()
  frame()
  tree.visible = true
  assert.equal(frame(), true)
  assert.equal(frame(), false)
  sun.shadow.mapSize.setScalar(3072)
  assert.equal(frame(), true)
})

test('the frustum centre may drift a quarter texel before an update', () => {
  const { frame, sun } = setup()
  frame()
  const texel = 76 / 2048
  sun.target.position.x += texel * 0.2
  sun.position.x += texel * 0.2
  assert.equal(frame(), false)
  // The drift accumulates against the last rendered map.
  sun.target.position.x += texel * 0.2
  sun.position.x += texel * 0.2
  assert.equal(frame(), true)
})

test('extra cameras in one frame reuse the map; invalidate forces it', () => {
  const { frame, policy, camera } = setup()
  frame()
  const mirror = new T.PerspectiveCamera()
  assert.equal(frame(mirror, true), false)
  policy.invalidate()
  assert.equal(frame(camera, true), true)
})

test('the shadow camera itself is not checked', () => {
  const { frame, sun, rider, policy } = setup()
  frame()
  rider.position.y += 1
  const before = policy.stats.checks
  frame(sun.shadow.camera, true)
  assert.equal(policy.stats.checks, before)
})

test('vertex animation (a flag) waits for the idle refresh', () => {
  const { frame, rider } = setup(2)
  frame()
  const flag = rider.geometry.attributes.position
  const updates = []
  for (let i = 0; i < IDLE_REFRESH[2] * 2; i++) {
    flag.setY(0, Math.sin(i))
    flag.needsUpdate = true
    updates.push(frame())
  }
  assert.equal(updates.filter(Boolean).length, 2, 'refreshed on the ultra cadence, not every frame')
})

test('instances rewritten with the same matrices do not update; moved instances do', () => {
  const { scene, frame, policy } = setup()
  const twigs = new T.InstancedMesh(new T.BoxGeometry(), new T.MeshStandardNodeMaterial(), 8)
  twigs.castShadow = true
  scene.add(twigs)
  const node = new T.Object3D()
  const write = (shift = 0) => {
    // Rebuilt every frame, as a per-frame scatter does.
    for (let i = 0; i < 3; i++) {
      node.position.set(i, 0, shift)
      node.updateMatrix()
      twigs.setMatrixAt(i, node.matrix)
    }
    twigs.count = 3
    twigs.instanceMatrix.needsUpdate = true
  }
  write()
  frame()
  write()
  assert.equal(frame(), false, 'same content, new version')
  write(0.5)
  assert.equal(frame(), true, 'an instance moved')
  assert.equal(policy.stats.causeObject, twigs)
  write(0.5)
  assert.equal(frame(), false)
  twigs.count = 2
  assert.equal(frame(), true, 'an instance dropped')
})

test('a draw run outside the loop starts a new frame for the shadow pass', () => {
  // Three's ShadowNode renders a map once per camera and frame id. A held game jumping to a
  // scene shares the last frame's id; without a new id its shadow update is dropped.
  const { scene, sun, rider, camera } = setup()
  const nodeFrame = { frameId: 7 }
  const draw = () => {
    scene.updateMatrixWorld()
    scene.onBeforeRender({ _nodes: { nodeFrame } }, scene, camera, null)
    const updated = sun.shadow.needsUpdate
    sun.shadow.needsUpdate = false
    return updated
  }
  assert.equal(draw(), true)
  rider.position.x += 5
  assert.equal(draw(), true)
  assert.equal(nodeFrame.frameId, 7, 'passes of one loop frame keep sharing its id')
  rider.position.x += 5
  assert.equal(drawOutsideLoop(draw), true)
  assert.equal(nodeFrame.frameId, 8, 'the draw outside the loop gets a new frame')
  assert.equal(draw(), false)
  assert.equal(nodeFrame.frameId, 8, 'and the loop goes on as before')
  holdLoop(true)
  draw()
  draw()
  holdLoop(false)
  assert.equal(nodeFrame.frameId, 10, 'every draw while the loop is held is its own frame')
})
