import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createCourse } from '../src/rush/course.js'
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
