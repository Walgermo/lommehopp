import test from 'node:test'
import assert from 'node:assert/strict'
import {
  snowWindGradient,
  snowBankLight,
  snowGlitter,
  snowScatterLight,
  horizonSnowAccent,
} from '../src/gpu/snow-surface.js'

test('snow-surface exports shared TSL Fn builders', () => {
  for (const fn of [snowWindGradient, snowBankLight, snowGlitter, snowScatterLight, horizonSnowAccent]) {
    assert.equal(typeof fn, 'function')
  }
})
