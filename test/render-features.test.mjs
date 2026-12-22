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
  assert.equal(kvalitet.sunCascades, 3)
  assert.equal(ultra.sunCascades, 3)
  assert.equal(renderFeatures('kvalitet', { mobile: true }).sunMapSize, 1536)
  assert.equal(kvalitet.bloom, true)
  assert.equal(ultra.bloom, true)
  // AO radius is in world units (metres) and reaches a ski-to-snow contact.
  assert.ok(kvalitet.ao.radius >= 1 && kvalitet.ao.radius <= 1.5)
  assert.deepEqual(tiers, ['ytelse', 'kvalitet', 'ultra'])
})

test('?realism= switches single features off, never on', () => {
  const f = renderFeatures('ultra', { search: '?realism=-ao,-cascades,-bloom' })
  assert.equal(f.ao, null)
  assert.equal(f.sunCascades, 0)
  assert.equal(f.bloom, false)
  assert.equal(f.cutoutCoverage, true)
  assert.equal(renderFeatures('ytelse', { search: '?realism=ao' }).ao, null)
  assert.deepEqual([f.msaa, f.transientDepth], [true, true])
  const plain = renderFeatures('kvalitet', { search: '?realism=-msaa,-transient' })
  assert.deepEqual([plain.msaa, plain.transientDepth, plain.bloom], [false, false, true])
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
  // The shadow override copies alphaTest; hardware coverage only inside an
  // opted-in draw, so compact-lens's focus alpha never becomes coverage.
  assert.equal(leaves.alphaTest, 0.34)
  assert.equal(leaves.alphaToCoverage, false)
  assert.equal(
    withCutoutCoverage('coverage', () => leaves.alphaToCoverage),
    true,
  )
  assert.equal(leaves.alphaToCoverage, false)
  assert.equal(plain.alphaToCoverage, false)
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

test('screen AO reaches only lit, opaque, depth-writing materials', async () => {
  const { MeshStandardNodeMaterial, NodeMaterial } = await import('three/webgpu')
  const { receivesScreenAO, screenAOBudget } = await import('../src/gpu/screen-ao.js')
  assert.equal(receivesScreenAO(new MeshLambertNodeMaterial()), true)
  assert.equal(receivesScreenAO(new MeshStandardNodeMaterial()), true)
  assert.equal(receivesScreenAO(new MeshBasicNodeMaterial()), false)
  assert.equal(receivesScreenAO(new MeshLambertNodeMaterial({ transparent: true })), false)
  assert.equal(receivesScreenAO(new MeshLambertNodeMaterial({ depthWrite: false })), false)
  assert.equal(receivesScreenAO(new NodeMaterial()), false)
  assert.deepEqual(screenAOBudget(null, { x: 1280, y: 720 }), { passes: 0, taps: 0, bytes: 0 })
  const kvalitet = screenAOBudget(renderFeatures('kvalitet').ao, { x: 1280, y: 720 })
  assert.equal(kvalitet.passes, 2)
  assert.equal(kvalitet.bytes, 2 * 640 * 360 * 8)
})

test('a camera cut drops the reprojected AO', async () => {
  const { PerspectiveCamera } = await import('three/webgpu')
  const { cameraCut } = await import('../src/gpu/screen-ao.js')
  assert.equal((await import('../src/lens.js')).cameraCut, cameraCut)
  const camera = new PerspectiveCamera()
  camera.position.set(0, 2, 5)
  camera.updateMatrixWorld()
  const view = camera.matrixWorldInverse.clone()
  camera.position.z -= 0.4
  assert.equal(cameraCut(view, camera), false)
  camera.position.z -= 4
  assert.equal(cameraCut(view, camera), true)
  camera.position.set(0, 2, 5)
  camera.rotation.y = 0.6
  assert.equal(cameraCut(view, camera), true)
})

test('lens installs AO only for tiers that ask for it and retires the shutter AO', async () => {
  const lens = await readFile(new URL('../src/lens.js', import.meta.url), 'utf8')
  assert.match(lens, /if \(features\.ao && !removeAO\)/)
  assert.match(lens, /d\.lessThan\(36\)\.and\(u\.screenAO\.not\(\)\)/)
  assert.match(lens, /ao\.scope\(\(\) => captureSceneAndViewZ\(scene, camera\)\)/)
})

test('sun cascades: none on ytelse, a tight first cascade on kvalitet and ultra', async () => {
  const { sunShadowPlan, sunShadowBytes, attachSunCascades } = await import('../src/gpu/sun-shadow.js')
  assert.equal(sunShadowPlan(renderFeatures('ytelse')), null)
  assert.equal(sunShadowBytes(null), 0)
  const kvalitet = sunShadowPlan(renderFeatures('kvalitet'))
  const ultra = sunShadowPlan(renderFeatures('ultra'))
  assert.equal(kvalitet.cascades, 3)
  assert.equal(ultra.cascades, 3)
  assert.ok(ultra.maxFar > kvalitet.maxFar)
  for (const plan of [kvalitet, ultra]) {
    assert.equal(plan.splits.at(-1), 1)
    assert.ok(plan.splits.every((s, i) => i === 0 || s > plan.splits[i - 1]))
    // The near cascade ends within ~16 units: contact range around the rider.
    assert.ok(plan.splits[0] * plan.maxFar <= 16)
    assert.ok(plan.far >= plan.lightMargin + plan.maxFar)
  }
  assert.equal(sunShadowBytes(kvalitet), 3 * 2048 * 2048 * 4)
  assert.equal(attachSunCascades({}, {}, {}, null), null)
})

test('scene keeps the sun shadow block delimited and cascades tier-gated', async () => {
  const scene = await readFile(new URL('../src/scene.js', import.meta.url), 'utf8')
  const block = scene.slice(scene.indexOf('// --- Sun shadow'), scene.indexOf('// --- end sun shadow'))
  assert.ok(block.length > 0)
  assert.match(block, /sunShadowPlan\(renderFeatures\(startProfile/)
  assert.match(block, /mapSize\.setScalar\(mobile \? 1024 : 2048\)/)
})

test('one picture table and one display curve for every mode', async () => {
  const { NeutralToneMapping, NoToneMapping } = await import('three/webgpu')
  const { PICTURES, DISPLAY_TONE_MAPPING, applyRendererPicture, picture, withDirectPicture } = await import(
    '../src/gpu/picture.js'
  )
  assert.equal(DISPLAY_TONE_MAPPING, NeutralToneMapping)
  for (const mode of ['main', 'fjordrush', 'hytta', 'skistua', 'pond', 'park', 'krasj']) {
    const p = picture(mode)
    assert.equal(p.curve, 'neutral')
    assert.ok(p.exposure > 0.5 && p.exposure < 2)
  }
  assert.throws(() => picture('nope'), RangeError)
  const renderer = {}
  // Direct-to-canvas draws get the curve in-material with the mode's exposure.
  assert.equal(applyRendererPicture(renderer, 'hytta').exposure, PICTURES.hytta.exposure)
  assert.equal(renderer.toneMapping, NeutralToneMapping)
  applyRendererPicture(renderer, 'skistua')
  assert.equal(renderer.toneMappingExposure, PICTURES.skistua.exposure)
  // Lens passes apply the curve themselves: the renderer must not tone map again.
  applyRendererPicture(renderer, 'main', { direct: false })
  assert.equal(renderer.toneMapping, NoToneMapping)
  assert.equal(withDirectPicture(renderer, 'main', () => renderer.toneMapping), NeutralToneMapping)
  assert.equal(renderer.toneMapping, NoToneMapping)
  assert.equal(PICTURES.main.vignette, 0.21)
  assert.equal(PICTURES.fjordrush.grade, 'fjord')
  const sources = await Promise.all(
    ['../src/lens.js', '../src/krasj/hytta/view.js', '../src/skistua/workshop.js', '../src/gpu/compact-lens.js'].map(
      (f) => readFile(new URL(f, import.meta.url), 'utf8'),
    ),
  )
  assert.match(sources[0], /displayTransform\(col, tex, picture/)
  assert.match(sources[0], /fjordGrade\(col, tex\)/)
  assert.match(sources[0], /withDirectPicture\(renderer, 'main'/)
  assert.match(sources[1], /applyRendererPicture\(renderer, 'hytta'\)/)
  assert.match(sources[2], /applyRendererPicture\(renderer, 'skistua'\)/)
  assert.match(sources[3], /displayTransform\(rgb, st, look/)
  assert.match(sources[3], /withDirectPicture\(renderer, mode/)
  for (const s of sources) assert.doesNotMatch(s, /ACESFilmicToneMapping|filmShoulder/)
})

test('cutout reads the raw alpha: three must not force it opaque first', () => {
  const material = new MeshLambertNodeMaterial({ alphaTest: 0.34 })
  const seen = []
  material.setupDiffuseColor = function () {
    // three forces alpha to 1 here when isOpaque(); that needs
    // alphaToCoverage === false and transparent === false.
    seen.push({ coverage: this.alphaToCoverage, alphaTest: this.alphaTest })
  }
  cutout(material)
  try {
    material.setupDiffuseColor({})
  } catch {
    // The TSL that follows needs a live node builder.
  }
  assert.deepEqual(seen, [{ coverage: true, alphaTest: 0 }])
  assert.equal(material.alphaToCoverage, false)
  assert.equal(material.alphaTest, 0.34)
})
