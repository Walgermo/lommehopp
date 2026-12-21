import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { MeshLambertNodeMaterial, MeshBasicNodeMaterial } from 'three/webgpu'
import { renderFeatures, tiers } from '../src/graphics.js'
import { cutout, cutoutCoverage, cutoutMode, isCutout, withCutoutCoverage } from '../src/gpu/cutout.js'

test('ytelse keeps every realism feature off', () => {
  for (const tier of [0, 'ytelse', -1, undefined, 'nope']) {
    const f = renderFeatures(tier)
    assert.equal(f.cutoutCoverage, false)
    assert.equal(f.ao, null)
    assert.equal(f.sunCascades, 0)
    assert.equal(f.bloom, false)
  }
})

test('kvalitet and ultra enable coverage cut-outs, AO and cascades', () => {
  const kvalitet = renderFeatures('kvalitet')
  const ultra = renderFeatures(2)
  assert.equal(kvalitet.cutoutCoverage, true)
  assert.equal(ultra.cutoutCoverage, true)
  assert.ok(kvalitet.ao && ultra.ao)
  assert.ok(ultra.ao.directions * ultra.ao.steps > kvalitet.ao.directions * kvalitet.ao.steps)
  assert.equal(kvalitet.sunCascades, 2)
  assert.equal(ultra.sunCascades, 3)
  assert.equal(renderFeatures('kvalitet', { mobile: true }).sunMapSize, 1536)
  assert.equal(kvalitet.bloom, false)
  assert.equal(ultra.bloom, true)
  assert.deepEqual(tiers, ['ytelse', 'kvalitet', 'ultra'])
})

test('?realism= switches single features off, never on', () => {
  const f = renderFeatures('ultra', { search: '?realism=-ao,-cascades' })
  assert.equal(f.ao, null)
  assert.equal(f.sunCascades, 0)
  assert.equal(f.cutoutCoverage, true)
  assert.equal(renderFeatures('ytelse', { search: '?realism=ao' }).ao, null)
})

test('coverage cut-outs only on multisampled targets that opted in', () => {
  assert.equal(cutoutMode({ enabled: true, samples: 4 }), 'coverage')
  assert.equal(cutoutMode({ enabled: true, samples: 0 }), 'test')
  assert.equal(cutoutMode({ enabled: true, samples: 1 }), 'test')
  assert.equal(cutoutMode({ enabled: false, samples: 4 }), 'test')
  assert.equal(cutoutMode(), 'test')
})

test('withCutoutCoverage scopes the uniform and restores it on throw', () => {
  assert.equal(cutoutCoverage.value, 0)
  assert.equal(
    withCutoutCoverage('coverage', () => cutoutCoverage.value),
    1,
  )
  assert.equal(cutoutCoverage.value, 0)
  assert.throws(() =>
    withCutoutCoverage('coverage', () => {
      throw new Error('draw failed')
    }),
  )
  assert.equal(cutoutCoverage.value, 0)
  assert.equal(
    withCutoutCoverage('test', () => cutoutCoverage.value),
    0,
  )
})

test('cutout keeps alphaTest for the shadow pass and is idempotent', () => {
  const leaves = new MeshLambertNodeMaterial({ alphaTest: 0.34 })
  const plain = new MeshLambertNodeMaterial({ alphaTest: 0.34 })
  const version = leaves.version
  assert.equal(cutout(leaves), leaves)
  assert.equal(cutout(leaves), leaves)
  assert.ok(isCutout(leaves))
  assert.ok(!isCutout(plain))
  // The shadow override copies alphaTest; the GPU gates coverage by samples.
  assert.equal(leaves.alphaTest, 0.34)
  assert.equal(leaves.alphaToCoverage, true)
  assert.equal(leaves.version, version)
  assert.notEqual(leaves.customProgramCacheKey(), plain.customProgramCacheKey())
  assert.throws(() => cutout(new MeshBasicNodeMaterial()), RangeError)
})

test('every alpha-tested material in src goes through cutout()', async () => {
  const sources = {
    forest: await readFile(new URL('../src/forest.js', import.meta.url), 'utf8'),
    hytta: await readFile(new URL('../src/krasj/hytta/exterior.js', import.meta.url), 'utf8'),
  }
  assert.match(sources.forest, /alphaTest: 0\.34[\s\S]{0,200}cutout\(mat\)/)
  assert.match(sources.hytta, /alphaTest: 0\.34[\s\S]{0,40}\}\)\s*cutout\(needles\)/)
})

test('lens scopes coverage to its multisampled capture and floors sky coverage', async () => {
  const lens = await readFile(new URL('../src/lens.js', import.meta.url), 'utf8')
  assert.match(lens, /withCutoutCoverage\(cutouts, \(\) => scenePass\.render/)
  assert.match(lens, /cutoutMode\(\{ enabled: features\.cutoutCoverage, samples: next\.target\.samples \}\)/)
  assert.match(lens, /max\(scene\.a, owned\)/)
})
