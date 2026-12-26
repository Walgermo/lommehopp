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
  makeFrameReflection,
  makeOpaqueScenePass,
  createScheduledOpaqueReflection,
  opaqueSceneStats,
  resetOpaqueSceneStats,
} from '../src/gpu/screen-reflection.js'

test('tierOpaqueBase matches pond SSR defaults', () => {
  assert.equal(tierOpaqueBase(0), 0)
  assert.equal(tierOpaqueBase(1), 1)
  assert.equal(tierOpaqueBase(2), 1)
})

test('opaqueScale stays within mild caps (no regression-hiding cuts)', () => {
  const full = opaqueScale({ tier: 1, coverage: 1, roughness: 0, weight: 1 })
  const roughFar = opaqueScale({ tier: 1, coverage: 0.1, roughness: 1, weight: 0.5 })
  assert.ok(full >= 0.72)
  assert.ok(full <= 1)
  assert.ok(roughFar >= 0.72)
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
    mrt: null,
    getMRT() {
      return this.mrt
    },
    setMRT(next) {
      this.mrt = next
    },
    renderCalls: 0,
    render() {
      // Colour and packed view-Z come out of the same draw.
      assert.equal(target?.textures.length, 2)
      assert.ok(this.mrt)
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
  // One MRT draw: opaque colour + linear view-Z (no DepthTexture).
  assert.equal(renderer.renderCalls, 1)
  assert.equal(renderer.mrt, null)
  assert.equal(bind.depth.value?.isDepthTexture, undefined)
  const vp = bind.viewProj.clone()
  assert.equal(pass.rebind(bind), true)
  assert.equal(renderer.renderCalls, 1)
  assert.equal(opaqueSceneStats.reuses, 1)
  assert.ok(bind.viewProj.equals(vp))
  assert.equal(pass.captureOrReuse(renderer, camera, bind, { capture: false, reuse: true, scale: 0.5 }), 'reused')
  assert.equal(renderer.renderCalls, 1)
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
    mrt: null,
    getMRT() {
      return this.mrt
    },
    setMRT(next) {
      this.mrt = next
    },
    renderCalls: 0,
    render() {
      // Colour and packed view-Z come out of the same draw.
      assert.equal(target?.textures.length, 2)
      assert.ok(this.mrt)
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
  assert.equal(renderer.renderCalls, 1)
  assert.equal(bind.depth.value?.isDepthTexture, undefined)
  const b = scheduled.update(renderer, camera, 1.01, bind, { weight: 1 })
  assert.equal(b.result, 'reused')
  assert.equal(renderer.renderCalls, 1)
  scheduled.invalidate('weather')
  const c = scheduled.update(renderer, camera, 1.02, bind, { weight: 1 })
  assert.equal(c.result, 'captured')
  assert.equal(renderer.renderCalls, 2)
  scheduled.dispose()
})

test('a skimming camera sees water even after the entry edge passes behind it', () => {
  for (const system of [T.WebGPUCoordinateSystem, T.WebGLCoordinateSystem]) {
    // At 90° FOV the far edge projects to y = −0.1 and the banks stay
    // off-screen, leaving the lower 45% of the frame covered by water.
    const camera = new T.PerspectiveCamera(90, 1, 0.1, 100)
    camera.coordinateSystem = system
    camera.updateProjectionMatrix()
    camera.position.set(0, 1, 0)
    const wide = [[-20, 0, 1], [20, 0, 1], [20, 0, -10], [-20, 0, -10]]
    assert.ok(Math.abs(estimatePondCoverage(camera, wide) - 0.45) < 1e-8)
    camera.position.set(0, 1, -80)
    assert.ok(estimatePondCoverage(camera) > 0.45)
    camera.lookAt(0, 0, -80)
    assert.ok(estimatePondCoverage(camera) > 0.999)
    camera.lookAt(0, 2, -80)
    assert.equal(estimatePondCoverage(camera), 0)
  }
})

test('pond coverage uses polygon area for angled views and clips at the far plane', () => {
  const camera = new T.PerspectiveCamera(90, 1, 0.1, 5)
  const diamond = [[0, 1, -1], [1, 0, -1], [0, -1, -1], [-1, 0, -1]]
  assert.ok(Math.abs(estimatePondCoverage(camera, diamond) - 0.5) < 1e-8)
  camera.position.z = 6
  assert.equal(estimatePondCoverage(camera, diamond), 0)
})

test('lens snapshots fit the smallest padded capture budget through a 4K resize', () => {
  const frame = new T.RenderTarget(1, 1, { count: 2 })
  const copy = makeFrameReflection(frame, frame.textures[1])
  const renderer = { render() {}, setRenderTarget() {} }
  const camera = new T.PerspectiveCamera()
  const bind = { colour: {}, depth: {}, viewProj: new T.Matrix4(), nearFar: new T.Vector2() }
  const target = copy.target
  assert.equal(target.depthBuffer, false)
  assert.equal(target.samples, 0)
  assert.deepEqual(target.textures.map((t) => [t.type, t.format]), [
    [T.HalfFloatType, T.RGBAFormat],
    [T.HalfFloatType, T.RedFormat],
  ])
  for (const [width, height] of [[412, 820], [960, 540], [3840, 2160]]) {
    frame.setSize(width, height)
    camera.aspect = width / height
    camera.updateProjectionMatrix()
    copy.capture(renderer, camera, frame, frame.textures[1], bind)
    assert.ok(bind.viewProj.equals(camera.projectionMatrix))
    assert.deepEqual([target.width, target.height], [width, height])
    for (const tier of [1, 2]) {
      // Minimum nonzero scale, rounded up in 1/32 steps and padded on each side.
      const scale = opaqueScale({ tier, coverage: 0, roughness: 1, weight: 0.01 })
      const padded = Math.ceil(scale * 32) / 32 * (tier === 2 ? 1.2 : 1.16)
      const pixels = Math.round(width * padded) * Math.round(height * padded)
      // RGBA16F + R16F vs RGBA8 + RGBA16F + at least 16 bits of depth.
      assert.ok(target.width * target.height * 10 <= pixels * 14)
    }
  }
  copy.dispose()
  frame.dispose()
})
