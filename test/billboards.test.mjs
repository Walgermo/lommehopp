import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three/webgpu'
import { uniform } from 'three/tsl'
import { powder } from '../src/park/powder.js'
import { createRun, step } from '../src/park/physics.js'
import { powderFX } from '../src/spray.js'

test('park mist uses one UV quad per live particle and clears when returning to the start', () => {
  const scene = new T.Scene()
  const draw = powder(scene, false, false)
  const veil = scene.children.find((o) => o.geometry.attributes.mist)
  const geometry = veil.geometry
  assert.ok(veil.isMesh && geometry.isInstancedBufferGeometry && veil.material.vertexNode)
  assert.equal(geometry.index.count, 6)
  assert.equal(geometry.attributes.uv.count, 4)
  assert.equal(geometry.attributes.position.count, 4)
  assert.ok(geometry.attributes.particleCenter.isInstancedBufferAttribute)
  assert.ok(geometry.attributes.mist.isInstancedBufferAttribute)
  const r = createRun()
  while (r.tick < 331) step(r, 0)
  draw(r, 720)
  assert.ok(geometry.instanceCount > 0)
  assert.ok(geometry.instanceCount <= geometry.attributes.mist.count)
  draw(createRun(), 720)
  assert.equal(geometry.instanceCount, 0)
})

test('spray ring rewinds and flurry quality changes only the live instance count', () => {
  const scene = new T.Scene()
  const weather = uniform(new T.Vector3(1, 0, 1))
  const quality = uniform(1)
  const spray = powderFX(
    scene,
    { slope: () => [0, 0] },
    false,
    uniform(0),
    new T.SpotLight(),
    weather,
    quality,
    { reset() {} },
  )
  const rider = {
    tick: 0,
    x: 0,
    s: 0,
    y: 0,
    v: 16,
    vx: 0,
    vy: 0,
    hard: 0,
    lean: 0,
    sink: 0,
    yaw: 0,
    brushes: [],
  }
  const frames = [rider]
  const draw = (tick) => spray.update(frames, { ...rider, tick }, 0, 720)
  const cloud = scene.children.find((o) => o.geometry.attributes.birth)
  const snow = scene.children.find((o) => o.renderOrder === 4)
  draw(1)
  const emitted = cloud.geometry.instanceCount
  assert.ok(emitted > 0 && emitted < cloud.geometry.attributes.birth.count)
  const max = snow.geometry.attributes.particleCenter.count
  assert.equal(snow.geometry.instanceCount, Math.floor(0.78 * max))
  draw(1)
  assert.equal(cloud.geometry.instanceCount, emitted)
  quality.value = 0
  draw(0)
  assert.equal(cloud.geometry.instanceCount, 0)
  assert.equal(snow.geometry.instanceCount, Math.floor(0.48 * max))
  quality.value = 2
  weather.value.z = 0
  draw(1)
  assert.equal(cloud.geometry.instanceCount, emitted)
  assert.equal(snow.geometry.instanceCount, max)
  assert.equal(snow.visible, false)
})
