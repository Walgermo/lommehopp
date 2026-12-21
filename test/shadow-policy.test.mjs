import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three/webgpu'
import { shadowPolicy, IDLE_REFRESH } from '../src/gpu/shadow-policy.js'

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
  rider.position.x += 0.001
  assert.equal(frame(), true)
  rider.rotation.y += 0.01
  assert.equal(frame(), true)
  assert.equal(frame(), false)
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
