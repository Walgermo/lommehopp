import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as T from 'three/webgpu'
import { skyPreset } from '../src/graphics.js'
import { createRun, DT, HZ } from '../src/pond/physics.js'
import { createSpray, sprayPalette } from '../src/pond/spray.js'
import { stepWithTrail } from '../src/pond/wake.js'

test('spray follows the bank lighting from warm sunlight to blue hour and moonlight', () => {
  function palette(name) {
    const p = skyPreset(name)
    const evening = name === 'blaatime' || name === 'natt'
    const sky = new T.HemisphereLight(p.ambient, p.bounce, p.fill + (evening ? 0.44 : 0))
    const sun = new T.DirectionalLight(p.light, p.power)
    return sprayPalette(sky, sun)
  }
  const dawn = palette('morgen')
  assert.ok(dawn.glint.r > dawn.glint.b)
  for (const lighting of [palette('blaatime'), palette('natt')]) {
    assert.ok(lighting.mist.b > 2 * lighting.mist.r)
    assert.ok(lighting.mist.r < dawn.mist.r / 2)
    assert.ok(lighting.rim.b > lighting.mist.b && lighting.mist.b > lighting.pool.b)
  }
})

function impact(roll, v, cadence = 1, reduced = false) {
  const scene = new T.Scene()
  const spray = createSpray(scene, { tier: 1, reduced: { matches: reduced } })
  const geo = scene.getObjectByName('pondDroplets').geometry
  const { speed, birth } = geo.attributes
  const r = { ...createRun(), phase: 'water', entryAt: 1, s: 60, x: 9.6, y: 0, v, roll }
  for (let t = 1; t <= 40; t++) {
    stepWithTrail(r, 0)
    if (t % cadence === 0) spray.update(r, r.tick * DT)
  }
  assert.equal(r.crashAt, 1)
  const beads = []
  for (let i = 0; i < geo.instanceCount; i++) {
    assert.ok(Math.round(birth.getX(i) * HZ) - r.crashAt < HZ * 0.28)
    beads.push({ x: speed.getX(i), y: speed.getY(i), kind: birth.getW(i) })
  }
  spray.dispose()
  return beads
}

test('the splash throws the brighter rim towards the loaded edge and scales with strike speed', () => {
  const rim = (beads) => beads.filter(({ kind }) => kind === 0)
  const mean = (beads, axis) => beads.reduce((sum, b) => sum + b[axis], 0) / beads.length
  const fast = impact(0.29, 20)
  assert.ok(mean(rim(fast), 'x') < -2)
  assert.ok(mean(rim(impact(-0.29, 20)), 'x') > 2)
  assert.ok(mean(rim(fast), 'y') > 1.15 * mean(rim(impact(0.29, 8)), 'y'))
  assert.ok(fast.filter(({ kind }) => kind < 0).length > fast.length / 2, 'mostly translucent interior')
  assert.ok(fast.length <= HZ * 42)
  assert.ok(impact(0.29, 20, 1, true).length < fast.length)
})

test('skipped draws preserve the splash even after the input trail expires', () => {
  assert.deepEqual(impact(-0.29, 18, 20), impact(-0.29, 18))
})

test('mobile snow mist alternates edges even when drawing several ticks together', () => {
  const scene = new T.Scene()
  const spray = createSpray(scene, { tier: 0, mobile: true })
  const run = createRun()
  for (let i = 0; i < 12; i++) stepWithTrail(run, 0)
  spray.update(run, run.tick * DT)
  const geo = scene.getObjectByName('pondDroplets').geometry
  const { birth, particleCenter } = geo.attributes
  const sides = []
  for (let i = 0; i < geo.instanceCount; i++) {
    if (birth.getW(i) === 2) sides.push(Math.sign(particleCenter.getX(i)))
  }
  assert.equal(sides.length, run.tick)
  assert.ok(sides.every((side, i) => Math.abs(side) === 1 && side !== sides[i - 1]))
  spray.dispose()
})
