import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three/webgpu'
import {
  createReflectionPolicy,
  estimatePondCoverage,
  opaqueScale,
  pondRoughnessProxy,
  resetReflectionPolicyStats,
  reflectionPolicyStats,
  reuseIntervalSeconds,
  tierOpaqueBase,
  INVALIDATION,
} from '../src/gpu/reflection-policy.js'
import {
  makeOpaqueScenePass,
  createScheduledOpaqueReflection,
  opaqueSceneStats,
  resetOpaqueSceneStats,
} from '../src/gpu/screen-reflection.js'

test('tierOpaqueBase matches pond SSR defaults', () => {
  assert.equal(tierOpaqueBase(0), 0)
  assert.equal(tierOpaqueBase(1), 0.78)
  assert.equal(tierOpaqueBase(2), 0.9)
})

test('opaqueScale stays within mild caps (no regression-hiding cuts)', () => {
  const full = opaqueScale({ tier: 1, coverage: 1, roughness: 0, weight: 1 })
  const roughFar = opaqueScale({ tier: 1, coverage: 0.1, roughness: 1, weight: 0.5 })
  assert.ok(full >= 0.4)
  assert.ok(full <= 0.7)
  assert.ok(roughFar >= 0.4)
  assert.ok(roughFar <= full)
})

test('pondRoughnessProxy rises on water / crash', () => {
  assert.ok(pondRoughnessProxy(null) < 0.4)
  assert.ok(pondRoughnessProxy({ tick: 1, phase: 'water', danger: 1, v: 20 }) > 0.5)
  assert.ok(pondRoughnessProxy({ tick: 1, crash: true }) > pondRoughnessProxy({ tick: 1 }))
})

test('reuseIntervalSeconds is zero under high motion', () => {
  assert.equal(reuseIntervalSeconds({ tier: 1, roughness: 0.8, motionHigh: true }), 0)
  assert.ok(reuseIntervalSeconds({ tier: 1, roughness: 0.8, motionHigh: false }) > 0)
})

test('policy reuses when calm, captures after invalidate', () => {
  resetReflectionPolicyStats()
  const policy = createReflectionPolicy({ tier: 1 })
  const camera = new T.PerspectiveCamera(50, 16 / 9, 0.1, 100)
  camera.position.set(0, 4, 8)
  camera.rotation.set(0, 0, 0)
  camera.updateMatrixWorld()

  const first = policy.decide({ time: 1, camera, weight: 1, run: null })
  assert.equal(first.capture, true)
  policy.markCaptured(1, camera)

  const second = policy.decide({ time: 1.01, camera, weight: 1, run: null })
  assert.equal(second.reuse, true)
  assert.equal(second.capture, false)
  assert.ok(reflectionPolicyStats.reuses >= 1)

  policy.invalidate('lighting')
  const third = policy.decide({ time: 1.02, camera, weight: 1, run: null })
  assert.equal(third.capture, true)
  assert.equal(third.reason, 'lighting')
  assert.ok(reflectionPolicyStats.invalidations >= 1)
})

test('policy forces capture on fast camera move', () => {
  resetReflectionPolicyStats()
  const policy = createReflectionPolicy({ tier: 1 })
  const camera = new T.PerspectiveCamera(50, 16 / 9, 0.1, 100)
  camera.position.set(0, 4, 8)
  camera.updateMatrixWorld()
  policy.decide({ time: 1, camera, weight: 1 })
  policy.markCaptured(1, camera)

  camera.position.x += INVALIDATION.movePerFrame + 0.1
  camera.updateMatrixWorld()
  const next = policy.decide({ time: 1.01, camera, weight: 1 })
  assert.equal(next.capture, true)
  assert.equal(next.reason, 'motion')
})

test('estimatePondCoverage is in 0…1 for a looking camera', () => {
  const camera = new T.PerspectiveCamera(50, 16 / 9, 0.1, 500)
  camera.position.set(0, 12, 20)
  camera.lookAt(0, 0, -100)
  camera.updateMatrixWorld()
  camera.updateProjectionMatrix()
  const c = estimatePondCoverage(camera)
  assert.ok(c >= 0 && c <= 1)
})

test('opaque rebind holds matrices without a second render', () => {
  resetOpaqueSceneStats()
  const scene = new T.Scene()
  let target = null
  const renderer = {
    shadowMap: { autoUpdate: true },
    getRenderTarget: () => target,
    setRenderTarget: (next) => {
      target = next
    },
    getDrawingBufferSize(out) {
      return out.set(128, 72)
    },
    renderCalls: 0,
    render() {
      this.renderCalls++
    },
  }
  const camera = new T.PerspectiveCamera(50, 16 / 9, 0.1, 100)
  camera.position.set(0, 4, 8)
  camera.updateMatrixWorld()
  const pass = makeOpaqueScenePass({
    scene,
    getHide: () => [],
    getGuard: () => 0.08,
    getScale: () => 0.5,
  })
  const bind = {
    colour: { value: null },
    depth: { value: null },
    viewProj: new T.Matrix4(),
    nearFar: new T.Vector2(),
  }
  assert.equal(pass.capture(renderer, camera, bind), true)
  // Opaque scene draw + depth-pack blit (Metal-safe: water never samples DepthTexture).
  assert.equal(renderer.renderCalls, 2)
  assert.equal(bind.depth.value?.isDepthTexture, undefined)
  const vp = bind.viewProj.clone()
  assert.equal(pass.rebind(bind), true)
  assert.equal(renderer.renderCalls, 2)
  assert.equal(opaqueSceneStats.reuses, 1)
  assert.ok(bind.viewProj.equals(vp))
  assert.equal(pass.captureOrReuse(renderer, camera, bind, { capture: false, reuse: true, scale: 0.5 }), 'reused')
  assert.equal(renderer.renderCalls, 2)
  pass.dispose()
})

test('createScheduledOpaqueReflection captures then reuses', () => {
  resetOpaqueSceneStats()
  resetReflectionPolicyStats()
  const scene = new T.Scene()
  let target = null
  const renderer = {
    shadowMap: { autoUpdate: true },
    getRenderTarget: () => target,
    setRenderTarget: (next) => {
      target = next
    },
    getDrawingBufferSize(out) {
      return out.set(128, 72)
    },
    renderCalls: 0,
    render() {
      this.renderCalls++
    },
  }
  const camera = new T.PerspectiveCamera(50, 16 / 9, 0.1, 100)
  camera.position.set(0, 4, 8)
  camera.updateMatrixWorld()
  const scheduled = createScheduledOpaqueReflection({ scene, tier: 1 })
  const bind = {
    colour: { value: null },
    depth: { value: null },
    viewProj: new T.Matrix4(),
    nearFar: new T.Vector2(),
  }
  const a = scheduled.update(renderer, camera, 1, bind, { weight: 1 })
  assert.equal(a.result, 'captured')
  assert.equal(renderer.renderCalls, 2)
  assert.equal(bind.depth.value?.isDepthTexture, undefined)
  const b = scheduled.update(renderer, camera, 1.01, bind, { weight: 1 })
  assert.equal(b.result, 'reused')
  assert.equal(renderer.renderCalls, 2)
  scheduled.invalidate('weather')
  const c = scheduled.update(renderer, camera, 1.02, bind, { weight: 1 })
  assert.equal(c.result, 'captured')
  assert.equal(renderer.renderCalls, 4)
  scheduled.dispose()
})
