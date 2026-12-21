import test from 'node:test'
import assert from 'node:assert/strict'
import { compare, diffImage } from '../tools/visual-diff.mjs'

const image = (width, height, fill = () => [90, 120, 160]) => {
  const data = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) data.set([...fill(x, y), 255], 4 * (y * width + x))
  return { width, height, data }
}

test('identical images pass with zero difference', () => {
  const a = image(64, 36)
  const r = compare(a, image(64, 36))
  assert.equal(r.ok, true)
  assert.equal(r.max, 0)
})

test('scattered single-pixel noise passes, as from SwiftShader run to run', () => {
  const a = image(160, 90)
  const b = image(160, 90, (x, y) => ((x * 7 + y * 13) % 4999 === 0 ? [130, 120, 160] : [90, 120, 160]))
  const r = compare(a, b)
  assert.ok(r.max >= 40)
  assert.equal(r.ok, true, r.reason)
})

test('a small solid local change fails on the window measure', () => {
  const a = image(160, 90)
  const b = image(160, 90, (x, y) =>
    x >= 40 && x < 50 && y >= 20 && y < 30 ? [200, 60, 60] : [90, 120, 160],
  )
  const r = compare(a, b)
  assert.equal(r.ok, false)
  assert.match(r.reason, /block/)
  assert.ok(r.share < 0.01, 'the change is under 1% of the frame')
})

test('a faint global shift fails on the pixel share', () => {
  const r = compare(
    image(64, 36),
    image(64, 36, () => [90, 140, 160]),
    { block: 255 },
  )
  assert.equal(r.ok, false)
  assert.match(r.reason, /pixels differ/)
})

test('different sizes fail without throwing', () => {
  assert.equal(compare(image(64, 36), image(32, 18)).ok, false)
})

test('the diff image marks differing pixels in red', () => {
  const a = image(8, 8)
  const b = image(8, 8, (x, y) => (x === 3 && y === 3 ? [255, 255, 255] : [90, 120, 160]))
  const png = diffImage(a, compare(a, b).delta)
  const at = (x, y) => [...png.data.slice(4 * (y * 8 + x), 4 * (y * 8 + x) + 3)]
  assert.equal(at(3, 3)[0], 255)
  assert.equal(at(3, 3)[2], 0)
  assert.equal(at(0, 0)[0], at(0, 0)[2])
})
