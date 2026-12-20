import test from 'node:test'
import assert from 'node:assert/strict'
import { mobileBudget } from '../src/krasj/hytta/mobile-budget.js'

// iPad Safari can advertise a Mac platform even on the WebGL fallback.
Object.defineProperty(globalThis, 'navigator', {
  value: { platform: 'MacIntel', maxTouchPoints: 5 },
  configurable: true,
})
globalThis.location = new URL('https://example.org/hytta.html?renderer=webgl&grafikk=metal&stress=1&lang=en')
const { metal, expanded, portable, extreme, profileUrl } = await import('../src/krasj/hytta/profile.js')
const { OBJECTS } = await import('../src/krasj/hytta/layout.js')
const { freshRun, step } = await import('../src/krasj/hytta/physics.js')
const { benchmarkTape, benchmarkKey } = await import('../src/krasj/hytta/benchmark.js')
const { bestKey } = await import('../src/krasj/hytta/records.js')

test('touch Extreme accepts shared Mac links and keeps the full scored course on WebGL', () => {
  assert.ok(portable && expanded && extreme && !metal)
  assert.equal(OBJECTS.length, 598)
  assert.equal(bestKey, 'hytta.metal.best')
  const normal = new URL(profileUrl(false))
  assert.equal(normal.search, '?renderer=webgl&lang=en')
  const run = freshRun()
  for (const mask of benchmarkTape()) step(run, mask)
  assert.ok(run.done)
  assert.equal(run.events.length, 534)
  assert.equal(run.score, 134130)
  const canvas = { dataset: { rendererBackend: 'webgpu', graphicsTier: 'portable' }, width: 740, height: 900 }
  const key = benchmarkKey(canvas, false)
  canvas.dataset.graphicsTier = 'extreme'
  assert.notEqual(key, benchmarkKey(canvas, false))
})

test('mobile headroom rejects isolated stalls, steps down under load and restores slowly', () => {
  const b = mobileBudget()
  const max = b.current
  const sample = (dt, n = 1) => {
    for (let i = 0; i < n; i++) b.sample(dt, true, false)
  }
  sample(0.1)
  sample(0.016, 10)
  assert.equal(b.current, max)
  sample(0.044, 6)
  const mid = b.current
  assert.ok(mid.detail < max.detail && mid.clouds < max.clouds)
  sample(0.048, 12)
  assert.ok(b.current.pixels < mid.pixels && b.current.bursts < mid.bursts)
  sample(0.016, 60)
  assert.ok(b.current.pixels < mid.pixels)
  sample(0.016, 67)
  assert.equal(b.current, mid)
  b.sample(0.05, true, true)
  assert.equal(b.current, max)
  for (let i = 0; i < 20; i++) b.sample(0.06, true, true)
  assert.equal(b.current, max)
  for (const [width, height] of [
    [390, 844],
    [1024, 1366],
    [1280, 900],
  ]) {
    const ratio = b.ratio(width, height, 3)
    assert.ok(width * height * ratio ** 2 <= 1000001 && ratio <= 1.65)
  }
  sample(0.05, 12)
  b.sample(0.03, false, false)
  assert.equal(b.current, max)
})
