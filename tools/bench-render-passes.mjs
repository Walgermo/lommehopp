#!/usr/bin/env node
// Measure planar-reflection pass cost on Pond Skimming (secondary full-scene draw).
//
// Methodology:
// 1. Serve the Vite build; open vannsklie with graphics=kvalitet so mirrors are eligible.
// 2. Stay on the ready screen (camera ~18 m above the pond → weight ≈ 0.3, mirrors fire).
// 3. Sample window.__LOMMEHOPP_MIRROR__ stats + rAF deltas for N frames.
// 4. Repeat with ?mirror=off (no secondary scene render).
// 5. Report mirror renders/sec, throttle skips, and frame-time delta.
//
// Usage:
//   npm run build && node tools/bench-render-passes.mjs
//   BENCH_HOST='Apple M5 Pro' BENCH_OUT=docs/render-pass-bench-m5pro.json node tools/bench-render-passes.mjs

import { chromium } from 'playwright'
import { once } from 'node:events'
import { writeFile, mkdir } from 'node:fs/promises'
import { createApp } from '../server.mjs'

const FRAMES = Number(process.env.BENCH_FRAMES || 24)
const RUNS = Number(process.env.BENCH_RUNS || 2)
const RAF_DEADLINE_MS = Number(process.env.BENCH_RAF_MS || Math.max(120000, FRAMES * 8000))
const modes = [
  { id: 'mirror-on', query: 'renderer=webgl&grafikk=kvalitet' },
  { id: 'mirror-off', query: 'renderer=webgl&grafikk=kvalitet&mirror=off' },
]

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
    mean: sum / (sorted.length || 1),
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
  scene: 'pond-ready-kvalitet',
  notes:
    'Samples planar mirror stats on the Pond ready screen with graphics=kvalitet (tier 1 → 46 ms throttle). mirror-off disables the secondary scene render via ?mirror=off. Absolute ms on SwiftShader are software-bound; use M5 Pro JSON for hardware GPU.',
  modes: {},
}

try {
  for (const mode of modes) {
    const runs = []
    for (let run = 0; run < RUNS; run++) {
      const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
      const errors = []
      page.on('pageerror', (e) => errors.push(String(e.message || e)))
      await page.addInitScript(() => {
        localStorage.sound = 'off'
        localStorage.music = 'off'
        localStorage.graphics = 'kvalitet'
        localStorage.nick = 'PassBench'
      })
      await page.goto(`${base}/vannsklie.html?${mode.query}`, {
        waitUntil: 'domcontentloaded',
        timeout: 60000,
      })
      await page.waitForFunction(() => document.querySelector('canvas')?.dataset.rendererBackend, {
        timeout: 90000,
      })
      await page.waitForSelector('#drop:enabled', { timeout: 90000 }).catch(() => {})
      await page.waitForTimeout(1000)
      const sample = await page.evaluate(
        async ({ frameCount, deadlineMs }) => {
          const hook = window.__LOMMEHOPP_MIRROR__
          hook?.reset?.()
          const deltas = []
          let last = performance.now()
          await new Promise((resolve, reject) => {
            const hardStop = setTimeout(() => reject(new Error('rAF sample timeout')), deadlineMs)
            function tick(now) {
              deltas.push(now - last)
              last = now
              if (deltas.length >= frameCount + 5) {
                clearTimeout(hardStop)
                resolve()
              } else requestAnimationFrame(tick)
            }
            requestAnimationFrame(tick)
          })
          const stats = hook ? { ...hook.stats } : null
          const useful = deltas.slice(5)
          const elapsed = useful.reduce((a, b) => a + b, 0) / 1000
          return {
            deltas: useful,
            stats,
            mirrorRendersPerSec: stats && elapsed > 0 ? stats.renders / elapsed : null,
            disabled: typeof hook?.disabled === 'function' ? hook.disabled() : null,
            backend: document.querySelector('canvas')?.dataset.rendererBackend || null,
          }
        },
        { frameCount: FRAMES, deadlineMs: RAF_DEADLINE_MS },
      )
      runs.push({
        frame: summarize(sample.deltas),
        stats: sample.stats,
        mirrorRendersPerSec: sample.mirrorRendersPerSec,
        disabled: sample.disabled,
        backend: sample.backend,
        errors: errors.slice(0, 6),
      })
      await page.close()
    }
    const medians = runs.map((r) => r.frame.median).filter(Number.isFinite)
    const rates = runs.map((r) => r.mirrorRendersPerSec).filter(Number.isFinite)
    report.modes[mode.id] = {
      runs,
      aggregate: {
        medianOfMediansMs: summarize(medians).median,
        medianMirrorRendersPerSec: summarize(rates).median,
        meanMirrorRenders: summarize(runs.map((r) => r.stats?.renders ?? 0)).mean,
        meanSkippedThrottle: summarize(runs.map((r) => r.stats?.skippedThrottle ?? 0)).mean,
        meanAttempts: summarize(runs.map((r) => r.stats?.attempts ?? 0)).mean,
      },
    }
  }
} finally {
  await browser.close()
  app.close()
}

const on = report.modes['mirror-on']?.aggregate
const off = report.modes['mirror-off']?.aggregate
if (on && off && Number.isFinite(on.medianOfMediansMs) && Number.isFinite(off.medianOfMediansMs)) {
  report.delta = {
    frameMsSavedMedian: +(on.medianOfMediansMs - off.medianOfMediansMs).toFixed(3),
    mirrorRendersPerSecOn: on.medianMirrorRendersPerSec,
    throttleSkipsPerSample: on.meanSkippedThrottle,
    note: 'Positive frameMsSavedMedian means disabling mirrors made frames faster. On vsync-locked hardware both sides may read ~16.7 ms.',
  }
}

await mkdir('docs', { recursive: true })
const outPath = process.env.BENCH_OUT || 'docs/render-pass-bench.json'
await writeFile(outPath, JSON.stringify(report, null, 2))
console.log(JSON.stringify(report, null, 2))
console.log('Wrote', outPath)
