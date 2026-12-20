import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three/webgpu'
import { snowfall } from '../src/gi/snowfall.js'
import { createCourse } from '../src/rush/course.js'
import { raceForecast } from '../src/rush/forecast.js'
import { roofLine } from '../src/rush/bridge.js'
import { createSpray } from '../src/pond/spray.js'
import { createRun } from '../src/pond/physics.js'

test('Fjordrush weather is shared across views and the sheltered volume follows the gallery grade', () => {
  const course = createCourse(3)
  const snow = raceForecast(course)
  assert.deepEqual(snow, raceForecast(createCourse(course.seed)))
  const covered = course.glades.filter((g) => g.covered)
  assert.equal(snow.roofs.length, covered.length)
  const [g] = covered
  const [roof] = snow.roofs
  assert.equal(roof.x, g.x)
  assert.ok(roof.width > 2 * g.halfWidth)
  const { eave } = roofLine(g, course.height)
  for (const s of [g.entry, g.exit]) {
    assert.ok(Math.abs(roof.y + roof.grade * (s - roof.s) - eave(s) - 2.4) < 1e-6)
  }
  const scene = new T.Scene()
  assert.equal(snowfall(scene, raceForecast(createCourse(152))), null)
  assert.equal(scene.children.length, 0)
  const full = snowfall(scene, { ...snow, tier: 2 })
  const seeds = scene.children[0].geometry.attributes.particleCenter.array
  full.dispose()
  const compact = snowfall(scene, { ...snow, tier: 0 })
  const subset = scene.children[0].geometry.attributes.particleCenter.array
  assert.ok(subset.length < seeds.length)
  assert.deepEqual(subset, seeds.subarray(0, subset.length))
  compact.dispose()
  assert.equal(scene.children.length, 0)
})

test('pond snow lives outside the mirror and stays active on dry resets', () => {
  const scene = new T.Scene()
  const spray = createSpray(scene, { tier: 1, snow: 1 })
  const overlay = scene.getObjectByName('pondSpray')
  const flakes = overlay.getObjectByName('Snowfall')
  const run = createRun()
  spray.update(run, 3)
  spray.reset()
  const visible = []
  scene.traverseVisible((obj) => {
    if (obj.isMesh) visible.push(obj)
  })
  assert.deepEqual(visible, [flakes])
  assert.equal(run.entryAt, 0)
  spray.dispose()
  assert.equal(scene.children.length, 0)
})
