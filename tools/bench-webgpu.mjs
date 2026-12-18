#!/usr/bin/env node
// Frame-time benchmarks for the WebGPU migration on Pond Skimming.
// Compares WebGPURenderer backends: native WebGPU vs forced WebGL 2.
//
// Usage:
//   node tools/bench-webgpu.mjs
//   GAME_DIST=dist BENCH_RUNS=3 BENCH_FRAMES=180 node tools/bench-webgpu.mjs
//
// Methodology:
// 1. Serve the Vite build through the local Node server.
// 2. For each `?renderer=` preference, open vannsklie.html, wait for the view
//    to boot (canvas dataset.rendererBackend), then sample requestAnimationFrame
//    deltas for N frames on the ready screen (idle scene — avoids run-start
//    hangs from nickname / phase transitions in headless CI).
// 3. Discard five warm-up frames. Report median and p95 per run, then the
//    median of those medians across runs.
// 4. Pair with tools/bench-wave-field.mjs for wave-step micro-benchmarks.

import { chromium } from 'playwright'
import { once } from 'node:events'
import { writeFile, mkdir } from 'node:fs/promises'
import { createApp } from '../server.mjs'

const FRAMES = Number(process.env.BENCH_FRAMES || 120)
const RUNS = Number(process.env.BENCH_RUNS || 2)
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
    median: percentile(sorted, 50),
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
  host: process.env.BENCH_HOST || 'cloud-agent',
  frames: FRAMES,
  runs: RUNS,
  scene: 'pond-ready',
  notes:
    'Samples rAF deltas on the Pond ready screen after #drop is enabled. Does not start a run (avoids nickname/phase flakiness in headless).',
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
        localStorage.graphics = 'lav'
        localStorage.nick = 'Bench'
      })
      await page.goto(`${base}/vannsklie.html?renderer=${mode}`, {
        waitUntil: 'domcontentloaded',
        timeout: 60000,
      })
      await page.waitForFunction(() => document.querySelector('canvas')?.dataset.rendererBackend, {
        timeout: 90000,
      })
      await page.waitForSelector('#drop:enabled', { timeout: 90000 }).catch(() => {})
      // Give the first few draws time to settle before sampling.
      await page.waitForTimeout(800)
      const meta = await page.evaluate(() => {
        const canvas = document.querySelector('canvas')
        return {
          api: canvas?.dataset.rendererApi || null,
          backend: canvas?.dataset.rendererBackend || null,
          preference: canvas?.dataset.rendererPreference || null,
          webgpuNavigator: Boolean(navigator.gpu),
        }
      })
      const timing = await page.evaluate(async (frameCount) => {
        const deltas = []
        let last = performance.now()
        await new Promise((resolve, reject) => {
          const hardStop = setTimeout(() => reject(new Error('rAF sample timeout')), 60000)
          function tick(now) {
            const dt = now - last
            last = now
            deltas.push(dt)
            if (deltas.length >= frameCount + 5) {
              clearTimeout(hardStop)
              resolve()
            } else requestAnimationFrame(tick)
          }
          requestAnimationFrame(tick)
        })
        return {
          deltas: deltas.slice(5),
          memory: performance.memory
            ? {
                usedJSHeapMB: +(performance.memory.usedJSHeapSize / 1e6).toFixed(1),
                totalJSHeapMB: +(performance.memory.totalJSHeapSize / 1e6).toFixed(1),
              }
            : null,
        }
      }, FRAMES)
      runs.push({
        meta,
        frame: summarize(timing.deltas),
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

await mkdir('docs', { recursive: true })
const outPath = process.env.BENCH_OUT || 'docs/webgpu-bench.json'
await writeFile(outPath, JSON.stringify(report, null, 2))
console.log(JSON.stringify(report, null, 2))
console.log('Wrote', outPath)
