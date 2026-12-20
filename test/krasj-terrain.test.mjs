import test from 'node:test'
import assert from 'node:assert/strict'
import {
  HOUSES,
  LENGTH,
  SEA_LEVEL,
  WIDTH,
  bounds,
  creek,
  crossSlope,
  height,
  routeX,
  slope,
} from '../src/krasj/terrain.js'

test('Fjellvik opens into two bowls, rejoins and offers two shoreline finishes', () => {
  const width = (s) => bounds(s).right - bounds(s).left
  const gap = (s) => routeX(s, 1) - routeX(s, -1)
  assert.ok(width(0) < 16 && width(115) > 50 && width(185) < 36 && width(245) > 48)
  assert.ok(gap(115) > 32 && gap(184) < 3 && gap(245) > 28 && gap(308) < 3 && gap(350) > 20)
  for (let s = 0; s <= LENGTH; s++) {
    const { left, right } = bounds(s)
    assert.ok(left >= -WIDTH && right <= WIDTH)
    for (const side of [-1, 1]) {
      const x = routeX(s, side)
      assert.ok(x >= left + 3 && x <= right - 3, 'Both routes need a full ski-width recovery margin')
      // At the 32 m/s speed cap a skier can traverse 14 m/s. Leave
      // steering authority for course corrections through each bend.
      assert.ok(Math.abs(routeX(s + 1, side) - x) * 32 < 11)
    }
  }
  for (const s of [85, 100, 115, 130]) {
    const x = routeX(s, -1)
    assert.equal(creek(s, x), 1)
    assert.equal(creek(s, routeX(s, 1)), 0)
    assert.ok(crossSlope(s, x - 4) < 0 && crossSlope(s, x + 4) > 0)
  }
  assert.ok(height(100, 18) - height(100, routeX(100, -1)) > 4)
  assert.ok(height(241, 0) - height(241, routeX(241, -1)) > 3)
})

test('Store foundations are level but the rest of each hillside keeps descending', () => {
  for (const { x, s, w, d } of HOUSES) {
    const y = height(s, x)
    for (let ds = 0; ds <= d; ds++) {
      for (let dx = -w / 2; dx <= w / 2; dx++) {
        assert.ok(Math.abs(height(s + ds, x + dx) - y) < 1e-8)
      }
    }
    const bypass = routeX(s, -Math.sign(x))
    assert.ok(height(s, bypass) - height(s + d, bypass) > 1)
  }
  assert.ok(Math.abs(height(0, 0) - height(LENGTH, 0) - 101) < 1e-8)
  assert.ok(height(350, 11) > SEA_LEVEL && height(350, 23) < SEA_LEVEL)
  assert.ok(height(LENGTH + 10, 0) < SEA_LEVEL)
})

test('No steps or uphill traps hide between props, even on the compact mesh', () => {
  for (let s = 0; s < LENGTH; s++) {
    const { left, right } = bounds(s)
    for (let x = Math.ceil(left); x < right - 1; x++) {
      const g = slope(s, x)
      assert.ok(g > -0.75 && g < 1e-6 && Math.abs(crossSlope(s, x)) < 0.75)
      // In a one-metre terrain cell the diagonal spans opposite
      // corners. The analytic contact patch should agree within 4 cm.
      const diagonal = (height(s, x + 1) + height(s + 1, x)) / 2
      assert.ok(Math.abs(height(s + 0.5, x + 0.5) - diagonal) < 0.04)
    }
  }
})
