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
    renderCalls: 0,
    render() {
      this.renderCalls++
      // Colour capture then view-Z override pass — water stays hidden for both.
      assert.equal(water.visible, false)
      assert.equal(bank.visible, true)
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
  // Opaque colour + linear view-Z override. Float DepthTexture may attach for Z-buffering
  // but materials must bind the packed colour view-Z, never the DepthTexture.
  assert.equal(renderer.renderCalls, 2)
  assert.equal(opaqueSceneStats.captures, 1)
  assert.equal(water.visible, true)
  assert.ok(bind.colour.value)
  assert.ok(bind.depth.value)
  assert.equal(bind.depth.value.isDepthTexture, undefined)
  assert.notEqual(bind.depth.value, pass.target.depthTexture)
  assert.ok(pass.target.width >= 1)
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
