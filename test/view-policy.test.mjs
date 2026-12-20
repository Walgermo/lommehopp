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

test('pixel ceilings cover 1080p at dpr 1 and stay below native 4K', () => {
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
