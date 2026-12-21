import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three/webgpu'
import {
  makeOpaqueScenePass,
  opaqueSceneStats,
  screenReflectionEnabled,
} from '../src/gpu/screen-reflection.js'
import { resetPassTiming, passTiming, timePass, endPassFrame } from '../src/gpu/pass-timing.js'

test('screenReflectionEnabled is on for quality tiers (default path)', () => {
  assert.equal(screenReflectionEnabled(1), true)
  assert.equal(screenReflectionEnabled(2), true)
  assert.equal(screenReflectionEnabled(0), false)
})

test('opaque scene pass hides listed meshes for the capture only', () => {
  opaqueSceneStats.captures = 0
  const scene = new T.Scene()
  const water = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial())
  const bank = new T.Mesh(new T.BoxGeometry(1, 1, 1), new T.MeshBasicMaterial())
  scene.add(water, bank)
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
      this.renderCalls++
      // One draw fills colour and view-Z (MRT) with the water hidden.
      assert.equal(water.visible, false)
      assert.equal(bank.visible, true)
      assert.equal(scene.overrideMaterial, null)
      assert.equal(target.depthBuffer, true)
      assert.equal(target.depthTexture, null)
      assert.equal(target.samples, 0)
      const [colour, viewZ] = target.textures
      assert.equal(colour.name, 'opaqueSceneColour')
      assert.equal(viewZ.name, 'opaqueSceneViewZ')
      assert.equal(viewZ.type, T.HalfFloatType)
      assert.equal(viewZ.minFilter, T.NearestFilter)
      assert.equal(viewZ.magFilter, T.NearestFilter)
      assert.ok(this.mrt.has('opaqueSceneColour') && this.mrt.has('opaqueSceneViewZ'))
    },
    getClearColor(out) {
      return out.set(0, 0, 0)
    },
    getClearAlpha: () => 1,
    setClearColor() {},
    autoClear: true,
  }
  const camera = new T.PerspectiveCamera(50, 16 / 9, 0.1, 100)
  camera.position.set(0, 4, 8)
  camera.updateMatrixWorld()
  const pass = makeOpaqueScenePass({
    scene,
    getHide: () => [water],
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
  // Opaque colour + linear view-Z in one draw. Materials bind packed colour view-Z only.
  assert.equal(renderer.renderCalls, 1)
  assert.equal(renderer.mrt, null)
  assert.equal(opaqueSceneStats.captures, 1)
  assert.equal(water.visible, true)
  assert.ok(bind.colour.value)
  assert.ok(bind.depth.value)
  assert.equal(bind.depth.value.isDepthTexture, undefined)
  assert.equal(!!pass.target.depthTexture, false)
  assert.ok(pass.target.width >= 1)
  pass.dispose()
})

test('failed SSR depth draw restores render state and rejects mismatched colour and depth', () => {
  const scene = new T.Scene()
  const camera = new T.PerspectiveCamera(60, 1, 0.1, 100)
  const background = new T.Color(0x112233)
  scene.background = background
  const water = new T.Group()
  scene.add(water)
  const pass = makeOpaqueScenePass({ scene, getHide: () => [water] })
  const previousDraw = () => {}
  const renderer = {
    autoClear: false,
    shadowMap: { autoUpdate: true },
    draw: previousDraw,
    getRenderObjectFunction() {
      return this.draw
    },
    setRenderObjectFunction(draw) {
      this.draw = draw
    },
    target: null,
    getRenderTarget() {
      return this.target
    },
    setRenderTarget(target) {
      this.target = target
    },
    getDrawingBufferSize: (size) => size.set(64, 64),
    mrt: null,
    getMRT() {
      return this.mrt
    },
    setMRT(next) {
      this.mrt = next
    },
    render() {
      if (this.fail) {
        assert.ok(this.mrt)
        throw new Error('depth failure')
      }
    },
  }
  const bind = { depth: {}, viewProj: new T.Matrix4(), nearFar: new T.Vector2() }
  pass.capture(renderer, camera, bind)
  renderer.fail = true
  assert.throws(() => pass.capture(renderer, camera, bind), /depth failure/)
  assert.equal(pass.rebind(bind), false)
  assert.equal(scene.overrideMaterial, null)
  assert.equal(scene.background, background)
  assert.equal(water.visible, true)
  assert.equal(renderer.draw, previousDraw)
  assert.equal(renderer.mrt, null)
  assert.equal(renderer.target, null)
  assert.equal(renderer.autoClear, false)
  assert.equal(renderer.shadowMap.autoUpdate, true)
  pass.dispose()
})

test('pass timing buckets accumulate sim vs picture', () => {
  resetPassTiming()
  timePass('sim', () => {})
  timePass('picture', () => {})
  endPassFrame()
  assert.equal(passTiming.frames, 1)
  assert.ok(passTiming.simMs >= 0)
  assert.ok(passTiming.pictureMs >= 0)
})
