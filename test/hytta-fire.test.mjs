import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { PNG } from 'pngjs'
import { FIRE_ATLAS, fireTongues, tongueCount } from '../src/krasj/hytta/fire-atlas.js'

const { width: W, height: H, columns: C, frames: F } = FIRE_ATLAS
const atlas = PNG.sync.read(readFileSync(new URL('../public/hytta/fire.png', import.meta.url)))

// Heat of frame k at texel (x, y), with y = 0 at the flame base.
function heat(k, x, y) {
  const row = (F / C - 1 - Math.floor(k / C)) * H + (H - 1 - y)
  return atlas.data[(row * atlas.width + (k % C) * W + x) * 4] / 255
}

function difference(a, b) {
  let sum = 0
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) sum += Math.abs(heat(a, x, y) - heat(b, x, y))
  return sum / (W * H)
}

test('The fire atlas matches the layout the shader samples', () => {
  assert.equal(atlas.width, W * C)
  assert.equal(atlas.height, H * (F / C))
  // Every frame has a lit base and a cool, dark top row.
  for (let k = 0; k < F; k++) {
    let base = 0,
      top = 0
    for (let x = 0; x < W; x++) {
      base = Math.max(base, heat(k, x, 2))
      top = Math.max(top, heat(k, x, H - 1))
    }
    assert.ok(base > 0.8, 'frame ' + k + ' base')
    assert.ok(top < 0.75, 'frame ' + k + ' top')
  }
})

test('The flame loops without a jump from the last frame to the first', () => {
  let typical = 0
  for (let k = 0; k < F - 1; k++) typical += difference(k, k + 1) / (F - 1)
  assert.ok(difference(F - 1, 0) < typical * 2.5, 'seam ' + difference(F - 1, 0) + ' vs ' + typical)
})

test('Each graphics tier draws more tongues than the one below it', () => {
  const counts = [0, 1, 2].map((tier) => tongueCount(tier, false))
  assert.ok(counts[0] < counts[1] && counts[1] < counts[2])
  assert.equal(tongueCount(2, true), counts[0])
  assert.equal(fireTongues(counts[2]).length, counts[2])
})
