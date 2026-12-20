import { test } from 'node:test'
import assert from 'node:assert/strict'

// This file runs in its own Node test process. Select the Mac-specific
// layout before loading any module that builds bins or score keys.
Object.defineProperty(globalThis, 'navigator', {
  value: { platform: 'MacIntel', gpu: {}, maxTouchPoints: 0 },
  configurable: true,
})
globalThis.location = new URL('https://example.org/hytta.html?grafikk=metal&renderer=webgpu')
const { OBJECTS } = await import('../src/krasj/hytta/layout.js')
const { step, freshRun, LIP, HZ } = await import('../src/krasj/hytta/physics.js')
const { benchmarkTape, crashMeter } = await import('../src/krasj/hytta/benchmark.js')
const { achievements, bestKey, filmKey } = await import('../src/krasj/hytta/records.js')

test('The Metal course has separate records and real cascading crates', () => {
  assert.equal(bestKey, 'hytta.metal.best')
  assert.equal(filmKey, 'hytta.metal.film.1')
  assert.equal(OBJECTS.length, 598)
  const crates = OBJECTS.filter((o) => o.kind === 'bruskasse')
  assert.equal(crates.length, 6)
  for (const base of crates) {
    const row = OBJECTS.filter((o) => o.support === base.id)
    assert.equal(row.length, 12)
    for (const o of row) {
      assert.equal(o.kind, 'julebrus')
      assert.equal(o.y, base.y + base.h)
      assert.ok(Math.abs(o.x - base.x) + o.w / 2 <= base.w / 2)
      assert.ok(Math.abs(o.s - base.s) + o.d / 2 <= base.d / 2)
    }
  }
})

test('The automated low carve replays identically at full destruction', () => {
  const tape = benchmarkTape()
  const run = freshRun()
  const replay = freshRun()
  for (const mask of tape) {
    if (run.jumpAt >= 0) assert.equal(mask, 0)
    step(run, mask)
    step(replay, replay.jumpAt < 0 ? mask : 15)
  }
  assert.deepEqual(replay, run)
  assert.ok(run.done)
  assert.equal(run.angle, 7)
  assert.equal(run.events.length, 534)
  assert.equal(run.score, 134130)
  assert.equal(new Set(run.events.map((e) => e.id)).size, run.events.length)
  assert.equal(
    run.score,
    run.events.reduce((score, e) => score + e.points, 0),
  )
})

test('Legal shots can reach every Metal target and all ten medals', () => {
  const seen = new Set(),
    medals = new Set()
  for (const turn of [0, 4, 8]) {
    for (const duration of turn ? [2, 12, 15, 18, 22, 26, 32, 48] : [0]) {
      for (const lift of turn ? [0, 1, 2, 25] : [0, 1, 2, 5, 10, 15, 20]) {
        const run = freshRun()
        while (!run.done && run.tick < 17 * HZ) {
          const remaining = ((LIP - run.s) / run.v) * HZ
          const pitch = lift <= 2 ? lift : remaining <= lift ? 1 : 0
          step(run, run.jumpAt >= 0 ? 0 : (remaining <= duration ? turn : 0) | pitch)
        }
        assert.ok(run.done)
        for (const e of run.events) seen.add(e.id)
        for (const award of achievements(run)) medals.add(award)
      }
    }
  }
  assert.deepEqual(
    OBJECTS.filter((o) => !seen.has(o.id)),
    [],
  )
  assert.equal(medals.size, 10)
})

test('The meter exposes a slow second inside a fast run', () => {
  const meter = crashMeter()
  assert.equal(meter.result(), null)
  for (let i = 0; i < 121; i++) meter.sample((i * 1000) / 60, 120000)
  for (let i = 1; i <= 25; i++) meter.sample(2000 + i * 40, 27000000)
  assert.deepEqual(meter.result(), { fps: 48, p95: 40, lowest: 25, peak: 27000000 })
})

test('Benchmark records reward steady fps and compare only matching settings', async () => {
  const { benchmarkKey, benchmarkBest, finishBenchmark } = await import('../src/krasj/hytta/benchmark.js')
  const canvas = { dataset: { rendererBackend: 'webgpu', graphicsTier: 'metal' }, width: 3024, height: 1964 }
  const key = benchmarkKey(canvas, false)
  const a = { fps: 60, lowest: 50, p95: 20, peak: 7200000, broken: 533, score: 131457 }
  const b = { ...a, fps: 58, lowest: 48, p95: 23 }
  assert.equal(finishBenchmark([a], key), null)
  assert.equal(finishBenchmark([a, { ...a, broken: 1 }], key), null)
  assert.equal(finishBenchmark([a, b], null).best, null)
  assert.equal(benchmarkBest(key), 0)
  const record = finishBenchmark([a, b], key)
  assert.equal(record.record, true)
  assert.equal(record.points, 5570)
  assert.equal(record.lowest, 48)
  assert.equal(record.p95, 23)
  assert.equal(finishBenchmark([b, b], key).best, 5570)
  assert.equal(finishBenchmark([a, b], key).record, false)
  assert.equal(finishBenchmark([a, a], key).best, 5700)
  assert.equal(benchmarkBest(benchmarkKey(canvas, true)), 0)
  canvas.width = 1512
  assert.equal(benchmarkBest(benchmarkKey(canvas, false)), 0)
  canvas.width = 3024
  canvas.dataset.rendererBackend = 'webgl'
  assert.equal(benchmarkBest(benchmarkKey(canvas, false)), 0)
  canvas.dataset.rendererBackend = 'webgpu'
  canvas.dataset.graphicsTier = 'extreme'
  assert.match(benchmarkKey(canvas, false), /^hytta\.benchmark\.5\./)
  assert.match(key, /^hytta\.benchmark\.5\./)
  assert.equal(benchmarkBest(benchmarkKey(canvas, false)), 0)
  canvas.dataset.graphicsTier = 'ultra'
  assert.equal(benchmarkBest(benchmarkKey(canvas, false)), 0)
  assert.equal(benchmarkBest(key), 5700)
})
