import assert from 'node:assert/strict'
import { test } from 'node:test'
import { TOY_HEIGHT, cm } from '../src/diorama-scale.js'
import { POND_BUOY_SCALE, pondBuoyMarkerSize } from '../src/pond/arena.js'
import { buoyRadius } from '../src/rush/sections.js'

test('pond course cones stay smaller than the toy skier', () => {
  const size = pondBuoyMarkerSize()
  assert.equal(size.scale, POND_BUOY_SCALE)
  assert.ok(POND_BUOY_SCALE < 1.58)
  assert.ok(size.visibleHeight < TOY_HEIGHT * 0.7)
  assert.ok(size.diameter < TOY_HEIGHT * 0.7)
  assert.ok(size.visibleHeight > TOY_HEIGHT * 0.4)
  assert.ok(cm(size.visibleHeight) < 9)
  assert.ok(cm(size.diameter) < 8)
})

test('fjordrush race drums keep their own buoy radius', () => {
  assert.equal(buoyRadius, 1.32)
})
