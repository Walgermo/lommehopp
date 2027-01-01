import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { buildSceneChart } from '../src/gpu/traced-light/scene-chart.js'
import { bakeLightChart } from '../src/gpu/traced-light/trace.js'
import { bakeWasm } from '../src/gpu/traced-light/wasm.js'

const { instance } = await WebAssembly.instantiate(
  await readFile(new URL('../public/light.wasm', import.meta.url)),
)
test('worker lighting matches reference bytes on offset grids and after memory growth', () => {
  const hill = {
    height: (x, s) => Math.sin(x) * 0.4 - 0.25 * s,
    obstacles: [
      [1, 0, 'pine', 0.4, 4],
      [-3, 1, 'rock', 2, 1],
    ],
  }
  for (const size of [8, 48, 3]) {
    const chart = buildSceneChart(hill, { minX: -5, minS: -4, maxX: size, maxS: size + 0.25, texel: 0.25 })
    for (const dir of [
      [0.8, 0.6, 0],
      [0, 1, 0],
      [-0.6, 0.48, 0.64],
      [0, -1, 0],
    ]) {
      const options = { rays: size === 48 ? 12 : 16, stride: size === 3 ? 1 : 4 }
      assert.deepEqual(bakeWasm(instance.exports, chart, dir, options), bakeLightChart(chart, dir, options))
    }
  }
})

test('overlap reuse matches fresh samples and resamples only exposed rows and columns', async () => {
  const { sceneChartSteps } = await import('../src/gpu/traced-light/scene-chart.js')
  let calls = 0
  const terrain = {
    height: (x, s) => {
      calls++
      return x * 0.6 + Math.sin(s)
    },
  }
  const bounds = { minX: 0, minS: 0, maxX: 16, maxS: 32, texel: 0.25 }
  const previous = buildSceneChart(terrain, bounds)
  for (const [x, s] of [
    [0, 8],
    [-2, 4],
    [2, -2],
    [32, 0],
    [0, 0],
    [0.04, 0],
  ]) {
    calls = 0
    const shifted = { minX: x, maxX: 16 + x, minS: s, maxS: 32 + s, texel: 0.25 }
    const job = sceneChartSteps(terrain, shifted, previous)
    let step
    do {
      step = job.next()
    } while (!step.done)
    const overlap = Number.isInteger(x * 4)
      ? Math.max(0, 65 - Math.abs(x * 4)) * Math.max(0, 129 - Math.abs(s * 4))
      : 0
    assert.equal(calls, 65 * 129 - overlap)
    assert.deepEqual(step.value, buildSceneChart(terrain, shifted))
  }
})

test('worker timeout, rejected module and seek cancellation keep the reference path available', async () => {
  const { lightBaker } = await import('../src/gpu/traced-light/bake-queue.js')
  const terrain = { height: (x, s) => x * Math.sin(s) }
  const bounds = { minX: 0, minS: 0, maxX: 4, maxS: 8, texel: 0.25 }
  const direction = [0, 1, 0]
  const expected = bakeLightChart(buildSceneChart(terrain, bounds), direction)
  const saved = globalThis.Worker
  let worker,
    now = 0
  try {
    globalThis.Worker = class {
      constructor() {
        worker = this
      }
      postMessage(message, transfer) {
        this.message = structuredClone(message, { transfer })
      }
      terminate() {
        this.stopped = true
      }
    }
    for (const failure of ['timeout', 'module', 'seek', 'settle', 'success']) {
      const baker = lightBaker(terrain, {}, () => now)
      const job = baker.begin(bounds, direction)
      assert.equal(job.step(Infinity), null)
      assert.equal(worker.message.chart.ground, undefined)
      if (failure === 'seek') {
        job.cancel()
        assert.equal(worker.onmessage, null)
        assert.deepEqual(baker.begin(bounds, direction).settle(), expected)
      } else if (failure === 'settle') {
        assert.deepEqual(job.settle(), expected)
      } else {
        if (failure === 'timeout') now += 5100
        else worker.onmessage({ data: failure === 'module' ? null : expected })
        assert.deepEqual(job.step(Infinity), expected)
        assert.equal(baker.stats.failed, Number(failure !== 'success'))
      }
      baker.dispose()
      assert.equal(worker.stopped, true)
    }
  } finally {
    if (saved === undefined) delete globalThis.Worker
    else globalThis.Worker = saved
  }
})

test('built-in course lighting posts bounds only, with a synchronous fallback on seek', async () => {
  const { lightBaker } = await import('../src/gpu/traced-light/bake-queue.js')
  const { raceTerrain } = await import('../src/finish.js')
  const { jumpField } = await import('../src/jump.js')
  const bounds = { minX: -4, minS: 411, maxX: 5, maxS: 436, texel: 0.25 }
  const direction = [-0.6, 0.48, 0.64]
  const saved = globalThis.Worker
  let sent
  try {
    globalThis.Worker = class {
      postMessage(message) {
        sent = structuredClone(message)
      }
      terminate() {}
    }
    for (const [course, terrain] of [['race', raceTerrain], ['jump', jumpField]]) {
      const baker = lightBaker(terrain, {}, () => 0)
      const job = baker.begin(bounds, direction)
      assert.equal(job.step(1), null)
      assert.deepEqual(sent, { course, bounds, direction, options: {} })
      assert.deepEqual(job.settle(), bakeLightChart(buildSceneChart(terrain, bounds), direction))
      baker.dispose()
    }
  } finally {
    if (saved === undefined) delete globalThis.Worker
    else globalThis.Worker = saved
  }
})
