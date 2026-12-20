import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolveWeatherName, skyPreset, skies } from '../src/graphics.js'
import {
  alpinePixelRatio,
  compactPixelRatio,
  compactViewport,
  compactTierIndex,
  defaultQualityName,
  isCompactView,
  rushTierIndex,
} from '../src/gpu/view-policy.js'
import { pisteCourseFlags } from '../src/alpine.js'
import { isAlpineCourse, soloCourseLength, soloTerrain } from '../src/solo-course.js'
import { jumpField } from '../src/jump.js'
import { raceTerrain } from '../src/finish.js'

test('weather presets use named fields and fall back to sol', () => {
  assert.equal(skyPreset('sol').power, 4.05)
  assert.equal(skyPreset('sol').density, 0.0098)
  assert.equal(skyPreset('natt').index, 1)
  assert.equal(skyPreset('missing').haze, skies.sol.haze)
  assert.deepEqual(Object.keys(skies.sol).sort(), [
    'ambient',
    'bounce',
    'cloud',
    'density',
    'dusk',
    'fill',
    'haze',
    'index',
    'light',
    'power',
    'snow',
  ])
})

test('weather name follows URL then stored night then sol', () => {
  assert.equal(resolveWeatherName('?natt=1', 'sol'), 'natt')
  assert.equal(resolveWeatherName('?dag=1', 'natt'), 'sol')
  assert.equal(resolveWeatherName('?vaer=sno', 'sol'), 'sno')
  assert.equal(resolveWeatherName('', 'night'), 'natt')
  assert.equal(resolveWeatherName('', 'skyet'), 'skyet')
  assert.equal(resolveWeatherName('?vaer=ukjent', null), 'sol')
})

test('compact view detection matches each boot rule', () => {
  assert.equal(isCompactView({ coarse: true, width: 1280, height: 720 }), true)
  assert.equal(isCompactView({ coarse: false, width: 759 }), true)
  assert.equal(isCompactView({ coarse: false, width: 800, height: 720 }), false)
  assert.equal(isCompactView({ coarse: false, width: 800, height: 500, minSide: 570 }), true)
})

test('tier defaults stay mode-specific', () => {
  assert.equal(defaultQualityName(false, 8), 'kvalitet')
  assert.equal(defaultQualityName(true, 8), 'ytelse')
  assert.equal(defaultQualityName(false, 4), 'ytelse')
  assert.equal(compactTierIndex({ requested: 'ultra', stored: 'ytelse', mobile: true }), 2)
  assert.equal(compactTierIndex({ requested: null, stored: null, mobile: true }), 0)
  assert.equal(compactTierIndex({ requested: null, stored: null, mobile: false }), 1)
  assert.equal(rushTierIndex({ stored: null, mobile: false, cores: 8 }), 1)
  assert.equal(rushTierIndex({ stored: null, mobile: false, cores: 4 }), 0)
  assert.equal(rushTierIndex({ stored: 'ultra', mobile: true, cores: 2 }), 2)
  assert.equal(rushTierIndex({ requested: 'ytelse', stored: 'ultra', mobile: false, cores: 8 }), 0)
  assert.equal(rushTierIndex({ requested: 'nope', stored: 'kvalitet', mobile: true, cores: 2 }), 1)
})

test('WebGL pixel ceilings cover 1080p at dpr 1 and stay below native 4K', () => {
  const hd = alpinePixelRatio({ dpr: 1, width: 1920, height: 1080, tier: 1, mobile: false })
  assert.equal(hd, 1)
  const uhd = alpinePixelRatio({ dpr: 1, width: 3840, height: 2160, tier: 2, mobile: false })
  assert.ok(uhd < 1)
  assert.ok(3840 * 2160 * uhd * uhd <= 5600000 + 1)
})

test('pixel ratio budgets keep alpine and compact ceilings', () => {
  const alpine = alpinePixelRatio({
    dpr: 2,
    width: 1280,
    height: 720,
    tier: 1,
    mobile: false,
  })
  const expectedAlpine = Math.min(2, 1.65, Math.sqrt(3100000 / (1280 * 720)))
  assert.equal(alpine, expectedAlpine)

  const compact = compactPixelRatio({
    dpr: 2,
    width: 390,
    height: 820,
    tier: 1,
    mobile: true,
  })
  const expectedCompact = Math.min(2, 1.65, Math.sqrt(1400000 / (390 * 820)))
  assert.equal(compact, expectedCompact)

  const adapted = alpinePixelRatio({
    dpr: 2,
    width: 1280,
    height: 720,
    tier: -1,
    mobile: false,
    scale: 0.8,
  })
  assert.equal(adapted, Math.min(2, 1, Math.sqrt(3100000 / (1280 * 720))) * 0.8)
})

test('piste course flags specialise jump vs wild snow', () => {
  assert.deepEqual(pisteCourseFlags({ jump: true }, 3), {
    isWild: false,
    jump: true,
    free: false,
    endless: false,
    gateX: 3,
  })
  assert.deepEqual(pisteCourseFlags({ free: true, endless: true }, 1.2), {
    isWild: true,
    jump: false,
    free: true,
    endless: true,
    gateX: 1.2,
  })
})

test('solo terrain and alpine detection stay course-specific', () => {
  assert.equal(soloTerrain(true), jumpField)
  assert.equal(soloTerrain(false), raceTerrain)
  const mountain = { LENGTH: 12, endless: true, treeline: Infinity }
  assert.equal(soloTerrain(false, mountain), mountain)
  assert.equal(soloCourseLength(mountain), 12)
  assert.equal(isAlpineCourse(mountain), true)
  assert.equal(isAlpineCourse({ endless: true, treeline: 40 }), false)
})

test('compact viewport tracks rotation, display density and adaptive budget in one resize', () => {
  const sizes = []
  const renderer = { setDrawingBufferSize: (...args) => sizes.push(args) }
  const camera = {}
  const viewport = compactViewport(renderer, camera, { tier: 2, mobile: false, metal: true })
  viewport.update(1512, 982, 2)
  viewport.update(1512, 982, 2)
  viewport.update(1512, 982, 1)
  viewport.update(0, 0, 0)
  assert.deepEqual(sizes, [
    [1512, 982, 2],
    [1512, 982, 1],
  ])
  const budget = {
    current: 1.5,
    ratio() {
      return this.current
    },
  }
  const phone = compactViewport(renderer, camera, { tier: 0, mobile: true, budget })
  phone.update(390, 844, 3)
  phone.update(844, 390, 3)
  budget.current = 1
  phone.update(844, 390, 3)
  assert.equal(camera.aspect, 844 / 390)
  assert.deepEqual(sizes.slice(2), [
    [390, 844, 1.5],
    [844, 390, 1.5],
    [844, 390, 1],
  ])
})

test('desktop Ultra scales physical pixels consistently across Retina and unscaled monitors', () => {
  for (const ratio of [alpinePixelRatio, compactPixelRatio]) {
    for (const [width, height] of [
      [3840, 2160],
      [5120, 2880],
      [6016, 3384],
    ]) {
      for (const dpr of [1, 2]) {
        const window = { width: width / dpr, height: height / dpr, dpr, tier: 2, mobile: false }
        const gpu = ratio({ ...window, webgpu: true })
        const gl = ratio({ ...window, webgpu: false })
        assert.equal(Math.floor(window.width * gpu), 3840)
        assert.equal(Math.floor(window.height * gpu), 2160)
        assert.ok(gl < gpu && window.width * window.height * gl ** 2 <= 5600001)
        assert.equal(ratio({ ...window, native: true, scale: 0.8 }), dpr)
      }
    }
  }
})

test('native mode guards both total area and long edges, without overriding mobile or split budgets', () => {
  const screen = { width: 6016, height: 3384, dpr: 1, tier: 2, webgpu: true, native: true }
  for (const ratio of [alpinePixelRatio, compactPixelRatio]) {
    assert.equal(ratio({ ...screen, dpr: 2 }), 1)
    assert.equal(ratio({ ...screen, width: 12000, height: 640 }), 8192 / 12000)
    assert.equal(ratio({ ...screen, width: 640, height: 12000 }), 8192 / 12000)
    for (const mode of [{ mobile: true }, { split: true }, { tier: 0 }, { tier: 1 }]) {
      const options = { ...screen, ...mode }
      assert.equal(ratio(options), ratio({ ...options, native: false }))
      assert.ok(ratio(options) < 1)
    }
  }
  const odd = { ...screen, width: 5003, height: 3001, split: true }
  const split = alpinePixelRatio(odd)
  assert.equal(split, Math.sqrt(5600000 / (odd.width * odd.height)))
  const half = odd.width / 2
  const pixels = Math.floor(odd.width * split)
  assert.equal(pixels % 2, 1)
  assert.equal(Math.floor(half * split) + Math.floor((half + 0.5 / split) * split), pixels)
})

test('Metal keeps its laptop benchmark size and compact desktop resizes on a DPR-only change', () => {
  const sizes = []
  const renderer = { backend: { isWebGPUBackend: true }, setDrawingBufferSize: (...args) => sizes.push(args) }
  const display = compactViewport(renderer, {}, { mobile: false, metal: true, tier: 2 })
  display.update(1512, 982, 2)
  display.update(1920, 1080, 1)
  display.update(1920, 1080, 2)
  display.update(1920, 1080, 2)
  assert.deepEqual(sizes, [
    [1512, 982, 2],
    [1920, 1080, 1],
    [1920, 1080, 2],
  ])
})

test('display sharpening leaves native samples alone and limits gain on large scaled windows', async () => {
  const { displayDetail } = await import('../src/gpu/focus-detail.js')
  assert.equal(displayDetail(1512, 982, 2, 1800), 1)
  assert.equal(displayDetail(3008, 1692, 2, 6016), 1)
  assert.equal(displayDetail(2560, 1440, 2, 3840), displayDetail(5120, 2880, 1, 3840))
  assert.ok(displayDetail(2560, 1440, 2, 3840) > 1)
  assert.equal(displayDetail(6016, 3384, 1, 1600), 1.55)
})
