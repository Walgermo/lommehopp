import test from 'node:test'
import assert from 'node:assert/strict'
import { Scene } from 'three/webgpu'
import { alpineLight } from '../src/alpine-light.js'
import { jumpField } from '../src/jump.js'
import { raceTerrain } from '../src/finish.js'
import { createMountain } from '../src/freeride.js'
import { createDescent } from '../src/wild.js'

test('The alpine drift window follows the same snow after a film cut or a traverse', () => {
  const scene = new Scene()
  const terrain = createDescent(123456)
  let samples = 0
  const lights = alpineLight(scene, {
    ...terrain,
    height(x, s) {
      samples++
      return terrain.height(x, s)
    },
  })
  const pos = scene.getObjectByName('Spindrift').geometry.attributes.position
  const frame = (x, s) => {
    samples = 0
    lights.update(s / 20, x, s, false)
    for (let i = 0; i < pos.count; i += 2) {
      const snow = terrain.height(pos.getX(i), -pos.getZ(i))
      assert.ok(Math.abs(pos.getY(i) - snow + 0.05) < 0.003)
    }
    return pos.array.slice()
  }
  const first = frame(0, 0)
  assert.equal(samples, 0)
  frame(-240, 4800)
  const all = samples
  const far = frame(-240, 4850)
  assert.ok(samples > 0 && samples < all / 2)
  frame(480, 352)
  assert.deepEqual(frame(-240, 4850), far)
  assert.deepEqual(frame(0, 0), first)
  lights.dispose()
  assert.equal(scene.children.length, 0)
})

test('Fixed alpine courses keep their own lamps and remove fixtures on disposal', () => {
  for (const terrain of [jumpField, raceTerrain, createMountain(123456)]) {
    const scene = new Scene()
    const lights = alpineLight(scene, terrain, { mobile: true, tier: 0 })
    lights.update(0, 0, 0, false)
    assert.equal(Boolean(scene.getObjectByName('Lanterns')), !terrain.free)
    lights.dispose()
    assert.equal(scene.children.length, 0)
  }
})
