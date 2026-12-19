#!/usr/bin/env node
// Frame-time benchmarks for the WebGPU migration on Pond Skimming.
// Compares WebGPURenderer backends: native WebGPU vs forced WebGL 2.
//
// Usage:
//   node tools/bench-webgpu.mjs
//   GAME_DIST=dist BENCH_RUNS=3 BENCH_FRAMES=180 node tools/bench-webgpu.mjs
//
// Each interval must span a real draw on the water, including wave compute.
// These are browser frame intervals, not measurements of GPU execution time.

import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { dirname } from 'node:path'
import { tiers } from '../src/graphics.js'
import { once } from 'node:events'
import { writeFile, mkdir } from 'node:fs/promises'
import { createApp } from '../server.mjs'

const FRAMES = Number(process.env.BENCH_FRAMES || 120)
const RUNS = Number(process.env.BENCH_RUNS || 2)
const tier = process.env.BENCH_TIER || 'kvalitet'
assert.ok(tiers.includes(tier), 'BENCH_TIER must be ytelse, kvalitet or ultra')
assert.ok([FRAMES, RUNS].every((n) => Number.isSafeInteger(n) && n > 0))
const modes = (process.env.RENDERER || 'webgpu,webgl').split(',').map((s) => s.trim())

function percentile(sorted, p) {
  if (!sorted.length) return NaN
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return sorted[i]
}

function summarize(samples) {
  const sorted = [...samples].sort((a, b) => a - b)
  const sum = sorted.reduce((a, b) => a + b, 0)
  return {
    n: sorted.length,
    median: (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2,
    p95: percentile(sorted, 95),
    mean: sum / sorted.length,
    min: sorted[0],
    max: sorted[sorted.length - 1],
  }
}

const app = createApp({ dbPath: ':memory:', dist: process.env.GAME_DIST || 'dist' })
app.listen(0, '127.0.0.1')
await once(app, 'listening')
const base = 'http://127.0.0.1:' + app.address().port

const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: [
    '--mute-audio',
    '--enable-unsafe-webgpu',
    '--ignore-gpu-blocklist',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
  ],
})

const report = {
  when: new Date().toISOString(),
  host: process.env.BENCH_HOST || process.platform + '-' + process.arch,
  frames: FRAMES,
  runs: RUNS,
  scene: 'pond-skim',
  tier,
  notes:
    'rAF intervals between game draws during a straight skim, after five warmup draws. Short runs report actual sample size.',
  modes: {},
}

try {
  for (const mode of modes) {
    const runs = []
    for (let run = 0; run < RUNS; run++) {
      const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
      const errors = []
      page.on('pageerror', (e) => errors.push(String(e.message || e)))
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text())
      })
      await page.addInitScript(() => {
        localStorage.sound = 'off'
        localStorage.music = 'off'
        localStorage.nick = 'Bench'
      })
      await page.goto(`${base}/vannsklie.html?renderer=${mode}&grafikk=${tier}&vaer=sol`, {
        waitUntil: 'domcontentloaded',
        timeout: 60000,
      })
      await page.waitForFunction(() => window.__GAME__?.ready, null, { timeout: 90000 })
      const meta = await page.evaluate(() => {
        const { api, backend, preference, hooks } = window.__GAME__.perf
        return { api, backend, preference, tier: hooks.water.tier, webgpuNavigator: Boolean(navigator.gpu) }
      })
      if (mode !== 'auto') assert.equal(meta.backend, mode, 'renderer silently fell back')
      assert.equal(meta.tier, tiers.indexOf(tier), 'unexpected water tier')
      await page.click('#drop:enabled')
      await page.waitForFunction(() => window.__GAME__.state.playMode === 'play')
      await page.keyboard.down('ArrowUp')
      await page.waitForFunction(() => window.__GAME__.state.phase === 'water', null, { timeout: 60000 })
      const timing = await page.evaluate(async (frameCount) => {
        const deltas = []
        const pass = window.__LOMMEHOPP_PASS__.stats
        let frame = pass.frames
        let last = null
        let firstTick, lastTick, start, end
        const deadline = performance.now() + 60000
        while (deltas.length < frameCount + 5) {
          const now = await new Promise(requestAnimationFrame)
          if (now > deadline) throw Error('timed out waiting for water frames')
          if (window.__GAME__.state.phase !== 'water') break
          if (pass.frames === frame) continue
          frame = pass.frames
          if (last !== null) deltas.push(now - last)
          last = now
          if (deltas.length === 5) {
            firstTick = window.__GAME__.state.tick
            start = { ...pass }
          } else if (deltas.length > 5) {
            lastTick = window.__GAME__.state.tick
            end = { ...pass }
          }
        }
        // Wall time within render callbacks. GPU submission may be asynchronous.
        const cpuPerDraw = {}
        if (end) {
          for (const key of ['simMs', 'mirrorMs', 'opaqueMs', 'atmosphereMs', 'pictureMs']) {
            cpuPerDraw[key] = +((end[key] - start[key]) / (end.frames - start.frames)).toFixed(3)
          }
        }
        return {
          firstTick,
          lastTick,
          cpuPerDraw,
          deltas: deltas.slice(5),
          memory: performance.memory
            ? {
                usedJSHeapMB: +(performance.memory.usedJSHeapSize / 1e6).toFixed(1),
                totalJSHeapMB: +(performance.memory.totalJSHeapSize / 1e6).toFixed(1),
              }
            : null,
        }
      }, FRAMES)
      assert.ok(timing.deltas.length, 'no water draws sampled')
      assert.deepEqual(errors.slice(0, 8), [], 'invalid benchmark due to browser errors')
      runs.push({
        meta,
        ticks: [timing.firstTick, timing.lastTick],
        frame: summarize(timing.deltas),
        cpuPerDraw: timing.cpuPerDraw,
        memory: timing.memory,
        errors: errors.slice(0, 8),
      })
      await page.close()
    }
    const medians = runs.map((r) => r.frame.median).filter((n) => Number.isFinite(n))
    const p95s = runs.map((r) => r.frame.p95).filter((n) => Number.isFinite(n))
    report.modes[mode] = {
      runs,
      aggregate: {
        medianOfMedians: summarize(medians).median,
        medianOfP95: summarize(p95s).median,
        backend: runs[0]?.meta?.backend,
        api: runs[0]?.meta?.api,
      },
    }
  }
} finally {
  await browser.close()
  app.close()
}

const outPath = process.env.BENCH_OUT || 'artifacts/pond.json'
await mkdir(dirname(outPath), { recursive: true })
await writeFile(outPath, JSON.stringify(report, null, 2))
console.log(JSON.stringify(report, null, 2))
console.log('Wrote', outPath)
