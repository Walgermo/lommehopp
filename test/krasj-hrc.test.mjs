import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { irradiance } from '../src/gi/reciprocal-hrc.js'
import { composeField, panes, xIndex, rowIndex, WIDTH, HEIGHT } from '../src/krasj/light-field.js'

test('Reciprocal transport across a glass partition, a clear gap and a solid wall', () => {
  const n = 32
  const wall = new Float64Array(n * n)
  const transfer = (from, to) => {
    const source = new Float64Array(n * n)
    source[from] = 1
    return irradiance(n, source, wall)[to]
  }
  for (let i = 0; i < n; i++) wall[i * n + 14] = i === 11 ? 0 : 0.65
  for (const [a, b] of [
    [77, 787],
    [290, 820],
    [408, 389],
    [417, 132],
    [252, 961],
  ]) {
    const energy = transfer(a, b)
    assert.ok(energy > 0 && Math.abs(energy - transfer(b, a)) < 1e-12)
  }
  const a = n * 13 + 6,
    b = n * 13 + 23
  const through = transfer(a, b)
  for (let i = 0; i < n; i++) wall[i * n + 14] = 1
  assert.equal(transfer(a, b), 0)
  wall.fill(0)
  assert.ok(transfer(a, b) > through && through > 0)
})

const data = readFileSync(new URL('../src/krasj/fjellvik.bin', import.meta.url))
test('All 17 glass breaks have local light, including the open-sided lodge. Reverse seeks restore the field', () => {
  const field = composeField(data),
    original = field.pixels.slice()
  assert.equal(panes.length, 17)
  assert.equal(field.update([]), false)
  for (const pane of panes) {
    const mask = { [pane.id]: true }
    assert.ok(field.update(mask))
    assert.equal(field.update(mask), false)
    let lit = 0
    for (let i = 0; i < original.length; i++) {
      if (original[i] === field.pixels[i]) continue
      assert.ok(original[i] < field.pixels[i])
      assert.ok(
        Math.abs((i % WIDTH) - xIndex(pane.x)) < 32 &&
          Math.abs(Math.floor(i / WIDTH) - rowIndex(pane.s)) < 32,
      )
      lit++
    }
    assert.ok(lit > 400)
    field.update([])
    assert.deepEqual(field.pixels, original)
  }
  const open = Object.fromEntries(panes.map((p) => [p.id, true]))
  field.update(open)
  const allOpen = field.pixels.slice()
  for (const pane of panes.toReversed()) {
    open[pane.id] = false
    field.update(open)
  }
  assert.deepEqual(field.pixels, original)
  for (const pane of panes) {
    open[pane.id] = true
    field.update(open)
  }
  assert.deepEqual(field.pixels, allOpen)
  for (let i = 0; i < WIDTH * HEIGHT; i++) {
    if (i % WIDTH === 0 || i % WIDTH === WIDTH - 1 || i < WIDTH || i >= WIDTH * (HEIGHT - 1))
      assert.equal(allOpen[i], 0)
  }
})
