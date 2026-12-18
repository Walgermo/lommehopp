import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fresnelDielectric, specularGGX, beerTransmittance, ETA_AIR, ETA_WATER } from '../src/gpu/optics.js'

test('optics exports dielectric constants and TSL callables', () => {
  assert.equal(ETA_AIR, 1)
  assert.equal(ETA_WATER, 1.333)
  assert.equal(typeof fresnelDielectric, 'function')
  assert.equal(typeof specularGGX, 'function')
  assert.equal(typeof beerTransmittance, 'function')
})
