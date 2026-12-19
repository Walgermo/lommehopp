import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  SOLAR_ANGULAR_DIAMETER,
  VOLUME_SURFACE_SUN_SCALE,
  LIGHT_BUDGET,
  solarPenumbraRadius,
  wrapDiffuse,
  waterBounceIntensity,
  volumeSunTint,
  balanceSunSky,
  applySolarPenumbra,
  setBakeHemiCut,
  bakeHemiCutActive,
} from '../src/gpu/architectural-light.js'
import * as T from 'three/webgpu'

test('solar angular diameter matches ~0.535°', () => {
  assert.ok(Math.abs(SOLAR_ANGULAR_DIAMETER - ((0.535 * Math.PI) / 180)) < 1e-4)
})

test('volume/surface sun scale stays the historical coupling constant', () => {
  assert.equal(VOLUME_SURFACE_SUN_SCALE, 0.24)
})

test('solar penumbra grows with occluder distance; finer maps need more texels for same world blur', () => {
  const near = solarPenumbraRadius({ frustumWidth: 50, mapSize: 2048, occluderDistance: 6 })
  const far = solarPenumbraRadius({ frustumWidth: 50, mapSize: 2048, occluderDistance: 14 })
  const fine = solarPenumbraRadius({ frustumWidth: 50, mapSize: 2048, occluderDistance: 8 })
  const coarse = solarPenumbraRadius({ frustumWidth: 50, mapSize: 1024, occluderDistance: 8 })
  assert.ok(far > near)
  assert.ok(fine > coarse)
  assert.ok(near >= 1.05 && far <= 4.2)
})

test('tier softness widens penumbra without inventing resolution cuts', () => {
  const base = solarPenumbraRadius({
    frustumWidth: 50,
    mapSize: 2048,
    occluderDistance: 7,
    tierSoftness: 1,
  })
  const ultra = solarPenumbraRadius({
    frustumWidth: 50,
    mapSize: 2048,
    occluderDistance: 7,
    tierSoftness: 1.55,
  })
  assert.ok(ultra > base)
})

test('wrap diffuse softens grazing light and stays in [0,1]', () => {
  assert.equal(wrapDiffuse(1, 0.35), 1)
  assert.ok(wrapDiffuse(0, 0.35) > 0)
  assert.equal(wrapDiffuse(-1, 0), 0)
  assert.ok(wrapDiffuse(-0.2, 0.35) >= 0)
  assert.ok(wrapDiffuse(0.5, 0.35) <= 1)
})

test('water bounce is a fraction of sun and respects budget', () => {
  assert.equal(waterBounceIntensity(4.05), 4.05 * 0.11 * LIGHT_BUDGET.waterBounce)
  assert.equal(waterBounceIntensity(0), 0)
})

test('volumeSunTint matches scale * intensity * colour', () => {
  const sun = new T.DirectionalLight(0xffebce, 3.92)
  const tint = volumeSunTint(new T.Color(), sun)
  const expected = sun.color.clone().multiplyScalar(sun.intensity * VOLUME_SURFACE_SUN_SCALE)
  assert.ok(Math.abs(tint.r - expected.r) < 1e-6)
  assert.ok(Math.abs(tint.g - expected.g) < 1e-6)
  assert.ok(Math.abs(tint.b - expected.b) < 1e-6)
})

test('balanceSunSky warms day key and can cut hemi when bake is active', () => {
  const sun = new T.DirectionalLight(0xffebce, 4)
  const hemi = new T.HemisphereLight(0xa7caff, 0xd7e4ff, 2)
  balanceSunSky({ sun, hemi }, { evening: false, bakeActive: true })
  assert.ok(sun.intensity > 4)
  assert.ok(hemi.intensity < 2 * LIGHT_BUDGET.hemiWithBake + 0.01)
})

test('registered stadium bake cuts hemi even when the caller omits bakeActive', () => {
  setBakeHemiCut(true)
  try {
    assert.equal(bakeHemiCutActive(), true)
    const sun = new T.DirectionalLight(0xffebce, 4)
    const hemi = new T.HemisphereLight(0xa7caff, 0xd7e4ff, 2)
    balanceSunSky({ sun, hemi }, { evening: false })
    assert.ok(hemi.intensity < 2 * LIGHT_BUDGET.hemiWithBake + 0.01)
  } finally {
    setBakeHemiCut(false)
  }
})

test('applySolarPenumbra writes shadow.radius from frustum + map size', () => {
  const sun = new T.DirectionalLight(0xffffff, 1)
  Object.assign(sun.shadow.camera, { left: -25, right: 25, top: 25, bottom: -25 })
  sun.shadow.mapSize.setScalar(2048)
  const radius = applySolarPenumbra(sun, { tier: 1, occluderDistance: 12 })
  assert.equal(sun.shadow.radius, radius)
  assert.ok(radius >= 1.05 && radius <= 4.2)
})

test('bake budget reduces hemi proxy so diffuse is not double-counted', () => {
  assert.ok(LIGHT_BUDGET.hemiWithBake < LIGHT_BUDGET.dynamicHemiProxy)
  assert.equal(LIGHT_BUDGET.dynamicDirect, 1)
})
