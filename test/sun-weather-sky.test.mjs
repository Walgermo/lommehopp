import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PerspectiveCamera, Scene, Vector3 } from 'three/webgpu'
import { horizon } from '../src/alpine.js'
import { makeLens } from '../src/lens.js'
import { SKY_DOME_LAYER } from '../src/gpu/atmosphere-pass.js'

const alpine = await readFile(new URL('../src/alpine-materials.js', import.meta.url), 'utf8')
const lens = await readFile(new URL('../src/lens.js', import.meta.url), 'utf8')
const atmosphere = await readFile(new URL('../src/gpu/atmosphere-pass.js', import.meta.url), 'utf8')
const park = await readFile(new URL('../src/park/view.js', import.meta.url), 'utf8')

test('direct views draw sky and ridges in one pass and leave the dome hidden for captures', () => {
  const scene = new Scene()
  const backdrop = horizon(scene, true, {})
  const sky = backdrop.userData.skyDome
  const ridge = backdrop.getObjectByName('summitAtmosphereMesh0')
  const views = [new PerspectiveCamera(), new PerspectiveCamera()]
  const draws = []
  // The dome lives on its own layer; default cameras (layer 0) never see it.
  assert.ok(sky.layers.isEnabled(SKY_DOME_LAYER) && !sky.layers.isEnabled(0))
  for (const camera of views) assert.equal(sky.layers.test(camera.layers), false)
  const renderer = {
    render(world, camera) {
      assert.equal(world, scene)
      assert.ok(sky.visible && ridge.visible)
      assert.ok(sky.layers.test(camera.layers) && ridge.layers.test(camera.layers))
      assert.ok(sky.renderOrder < ridge.renderOrder)
      assert.equal(sky.material.depthWrite, false)
      draws.push(camera)
    },
  }
  const draw = makeLens(renderer, false, {})
  for (const camera of views) {
    draw(scene, camera, new Vector3(), 0, 0, { tier: 0, clock: 0 })
    assert.equal(sky.layers.test(camera.layers), false)
  }
  assert.deepEqual(draws, views)
  renderer.render = () => {
    throw new Error('draw failed')
  }
  assert.throws(() => draw(scene, views[0], new Vector3(), 0, 0, { tier: 0, clock: 0 }), /draw failed/)
  assert.equal(sky.layers.test(views[0].layers), false)
})

test('sky disc stays readable on clear days and hides under high cloud', () => {
  assert.match(alpine, /const discR = max\(radii\.x\.mul\(3\.1\), float\(0\.0135\)\)/)
  assert.doesNotMatch(alpine, /const discR = max\(radii\.x, px\)/)
  assert.match(alpine, /smoothstep\(float\(0\.42\), float\(0\.72\), weather\.x\)/)
})

test('lens and pond blit paint a cream core without a dark solar iris', () => {
  for (const src of [lens, atmosphere]) {
    assert.doesNotMatch(src, /vec3\(0\.42, 0\.46, 0\.55\)/)
    assert.doesNotMatch(src, /smoothstep\(float\(0\.017\), float\(0\.032\)/)
    assert.match(src, /smoothstep\(float\(0\.01\), float\(0\.017\)/)
  }
  assert.match(lens, /vec3\(0\.99, 0\.90, 0\.68\)/)
  assert.doesNotMatch(lens, /vec3\(1\.52, 1\.34, 0\.92\)/)
  assert.match(atmosphere, /vec3\(1\.0, 0\.94, 0\.78\)/)
  assert.match(lens, /sky\.weather\.value\.x > 0\.72/)
  assert.match(atmosphere, /cloud > 0\.72/)
})

test('triksparken composites the depthless sky instead of drawing a hidden dome', () => {
  assert.match(park, /makeAtmospherePass\(\)/)
  assert.match(park, /atmosphere\.capture\(renderer, scene, cam\)/)
  assert.match(park, /atmosphere\.blit\(renderer, \{ focus: !!frame \}\)/)
  assert.match(park, /renderer\.autoClear = false/)
  assert.doesNotMatch(park, /sky\.children\[0\]\.renderOrder = 5/)
})

test('summits retain their grid winding and outer ridge with and without panorama', () => {
  // A column outside the central unwrapped view, sampled before the grid rewrite.
  const vertex = 13 * 411 + 50
  for (const panorama of [false, true]) {
    const backdrop = horizon(new Scene(), true, {}, false, panorama)
    const heights = panorama ? [-789.99939, -419.89059, -163.97618] : [-728.24426, -324.04187, -140.72255]
    for (const [layer, y] of heights.entries()) {
      const { index, attributes } = backdrop.getObjectByName('summitAtmosphereMesh' + layer).geometry
      assert.equal(attributes.position.count, 411 * 28)
      assert.equal(index.count, 410 * 27 * 6)
      assert.deepEqual(Array.from(index.array.slice(0, 6)), [0, 1, 412, 0, 412, 411])
      assert.ok(Math.abs(attributes.position.getY(vertex) - y) < 0.001)
      assert.ok(attributes.normal.getY(vertex) < 0)
    }
  }
})
