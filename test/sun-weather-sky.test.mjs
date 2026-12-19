import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const alpine = await readFile(new URL('../src/alpine-materials.js', import.meta.url), 'utf8')
const lens = await readFile(new URL('../src/lens.js', import.meta.url), 'utf8')
const atmosphere = await readFile(new URL('../src/gpu/atmosphere-pass.js', import.meta.url), 'utf8')
const park = await readFile(new URL('../src/park/view.js', import.meta.url), 'utf8')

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
  assert.match(park, /atmosphere\.blit\(renderer, \{ clear: true \}\)/)
  assert.match(park, /renderer\.autoClear = false/)
  assert.doesNotMatch(park, /sky\.children\[0\]\.renderOrder = 5/)
})
