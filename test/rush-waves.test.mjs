import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createCourse } from '../src/rush/course.js'
import { seaGrid } from '../src/rush/water.js'
import { drift, spectrum, waveHeight } from '../src/rush/waves.js'

test('Selv sammenfallende bølgetopper holder seg under fjordisen', () => {
  const peak = spectrum.reduce((sum, [, , w, a]) => sum + a * (1 + (0.5 * w * w * a) / 9.81), 0)
  assert.ok(peak < createCourse(557856).iceY)
})

test('Krusninger fra flere plask summeres og forsvinner. Repriser kan spole i begge retninger', () => {
  const hit = { finish: 65000, finishX: 0, finishS: 1070, stats: { splash: 110 } }
  const other = { ...hit, finishX: 1, finish: 65450 }
  const sample = (t, events) => waveHeight(0.35, 1071, t, events)
  const both = sample(65.7, [hit, other])
  assert.notEqual(both, sample(65.7, [hit]))
  for (const t of [64, 72]) assert.equal(sample(t, [hit, other]), sample(t))
  assert.equal(sample(65.7, [hit, other]), both)
  assert.equal(drift(hit, 0), 0)
  assert.ok(drift(hit, 0.05) < drift(hit, 2))
  assert.ok(drift(hit, 60) < 3)
})

test('Dønningene holder seg under iskanten og svinger rundt felles vannstand', () => {
  const course = createCourse(557856)
  let mean = 0
  for (let i = 0; i < 7200; i++) {
    const h = waveHeight(0, course.iceEdge(0), i / 60)
    assert.ok(Math.abs(h) < course.iceY)
    mean += h / 7200
  }
  assert.ok(Math.abs(mean) < 0.001)
})

test('Sjøen følger skiene fra råkene og gjennom en lang vannskli', () => {
  const { length, width } = createCourse(123456)
  for (const coarse of [false, true]) {
    const grid = seaGrid(length, true, coarse)
    const { position } = grid.attributes
    const { widthSegments: cols, heightSegments: rows } = grid.parameters
    assert.equal(grid.index.count / 3, coarse ? 87040 : 167552)
    const x = Array.from({ length: cols + 1 }, (_, i) => position.getX(i))
    const s = Array.from({ length: rows + 1 }, (_, i) => -position.getZ(i * (cols + 1))).reverse()
    // Half a period of the impact carrier, along each axis of the grid.
    for (const [axis, lo, hi] of [
      [x, -width, width],
      [s, length + 5, length + 78],
    ]) {
      for (let i = 1; i < axis.length; i++) {
        const step = axis[i] - axis[i - 1]
        assert.ok(step > 0)
        if (axis[i] >= lo && axis[i - 1] <= hi) assert.ok(step < Math.PI / 4.5, String(step))
      }
    }
    // At x = 0 the middle column runs through the ski. Interpolate between
    // the actual vertices, as the rasterizer does along that edge.
    for (let tick = 190; tick <= 230; tick++) {
      const h = (z) => waveHeight(0, z, 42 + tick / 60)
      for (let z = length + 50; z < length + 63; z += 0.125) {
        const i = s.findIndex((v) => v >= z)
        const a = s[i - 1],
          b = s[i]
        const y = h(a) + ((h(b) - h(a)) * (z - a)) / (b - a)
        assert.ok(Math.abs(h(z) - y) < 0.01, String(z))
      }
    }
    grid.dispose()
  }
})
