import test from 'node:test'
import assert from 'node:assert/strict'
import {
  snowWindGradient,
  snowBankLight,
  snowGlitter,
  snowSunLight,
  snowSkyLight,
  horizonSnowAccent,
} from '../src/gpu/snow-surface.js'
import { FoliageLightingModel, SnowLightingModel, useLightingModel } from '../src/gpu/surface-lighting.js'
import { MeshLambertNodeMaterial } from 'three/webgpu'

test('snow-surface exports shared TSL Fn builders', () => {
  for (const fn of [snowWindGradient, snowBankLight, snowGlitter, snowSunLight, snowSkyLight, horizonSnowAccent]) {
    assert.equal(typeof fn, 'function')
  }
})

test('snow and foliage lighting models replace Lambert and key the program cache', () => {
  const snow = new MeshLambertNodeMaterial()
  const plain = new MeshLambertNodeMaterial()
  useLightingModel(snow, function snowLight() {
    return new SnowLightingModel({ wrap: 0.12 })
  })
  assert.ok(snow.setupLightingModel() instanceof SnowLightingModel)
  assert.equal(snow.setupLightingModel().wrap, 0.12)
  assert.notEqual(snow.customProgramCacheKey(), plain.customProgramCacheKey())
  assert.ok(new FoliageLightingModel().transmission > 0)
})
