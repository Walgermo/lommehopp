import test from 'node:test'
import assert from 'node:assert/strict'
import { Group } from 'three'
import { createSlipstream } from '../src/rush/slipstream.js'
import { createSnow } from '../src/rush/riders-snow.js'

function chase() {
  const me = { id: 'a', draft: true, s: 100, x: 0, y: 0, v: 30, vx: 0, air: 0, lean: 0, tilt: 0 }
  const rival = { ...me, id: 'b', draft: false, s: 106, v: 24 }
  return [me, rival]
}

test('Draft intensity ramps with proximity and releases once on the overtaken side', () => {
  const read = createSlipstream()
  const riders = chase()
  const [me] = riders
  const initial = read(riders, me, 5).pull
  me.s += 4
  const close = read(riders, me, 5.2).pull
  assert.ok(close > initial)
  me.x = -1.8
  me.draft = false
  me.s += 2.1
  assert.equal(read(riders, me, 5.3).passAt, -Infinity)
  me.s += 0.5
  const pass = read(riders, me, 5.4)
  assert.equal(pass.passAt, 5.4)
  assert.ok(pass.side > 0)
  assert.ok(pass.pull < close)
  assert.equal(read(riders, me, 5.5).passAt, 5.4)
  assert.equal(read(riders, me, 1).passAt, -Infinity)
})

test('No slipstream without server draft, or release on a crash or packet gap', () => {
  for (const reason of ['noDraft', 'rivalCrash', 'ownCrash', 'gap']) {
    const read = createSlipstream()
    const riders = chase()
    const [me, rival] = riders
    me.draft = reason !== 'noDraft'
    assert.equal(read(riders, me, 2).leader, me.draft ? rival : null)
    me.draft = false
    me.fall = reason === 'ownCrash'
    rival.fall = reason === 'rivalCrash'
    me.s = rival.s + 1
    assert.equal(read(riders, me, reason === 'gap' ? 3 : 2.1).passAt, -Infinity)
  }
})

test('Snow wisps follow edge contact, stay local to one split camera and respect reduced motion', () => {
  const old = globalThis.matchMedia
  const motion = { matches: false }
  globalThis.matchMedia = () => motion
  const root = new Group()
  const snow = createSnow(root, { length: 1050, surface: () => 'powder', height: () => 0 })
  const layer = root.getObjectByName('slipstream')
  const riders = chase()
  const [me, rival] = riders
  try {
    for (let i = 0; i < 8; i++) {
      for (const r of riders) r.s += r.v / 30
      snow.update(riders, [], i / 30, me)
    }
    assert.ok(layer.visible)
    const clouds = root.children.filter((child) => child.geometry.isInstancedBufferGeometry)
    assert.equal(clouds.length, 5)
    for (const cloud of clouds) {
      assert.ok(cloud.geometry.attributes.particleCenter.isInstancedBufferAttribute)
      assert.equal(cloud.geometry.attributes.uv.count, 4)
      assert.equal(cloud.visible, cloud.geometry.instanceCount > 0)
    }
    assert.ok(layer.geometry.instanceCount > 0)
    assert.ok(layer.geometry.attributes.particleCenter.array.every(Number.isFinite))
    snow.update(riders, [], 7 / 30, rival)
    assert.ok(!layer.visible)
    motion.matches = true
    snow.update(riders, [], 7 / 30, me)
    assert.ok(!layer.visible)
    motion.matches = false
    me.draft = false
    me.s = rival.s + 0.6
    me.x = -1.5
    snow.update(riders, [], 0.3, me)
    me.s += 1
    snow.update(riders, [], 0.34, me)
    assert.ok(layer.visible)
    me.draft = true
    me.x = 0
    rival.s = me.s + 4
    rival.air = 0.8
    for (let i = 12; i < 32; i++) {
      me.s += 1
      rival.s += 1
      snow.update(riders, [], i / 30, me)
    }
    assert.ok(!layer.visible)
  } finally {
    snow.dispose()
    if (old) globalThis.matchMedia = old
    else delete globalThis.matchMedia
  }
})
