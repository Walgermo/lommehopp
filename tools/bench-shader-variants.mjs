#!/usr/bin/env node
// Focused bench: pond water reflection specialization (ssr vs sky).
//
// Compares existing quality presets — does NOT lower resolution or kill effects.
// - kvalitet → specialized `ssr` material (opaque+SSR march)
// - ytelse → specialized `sky` material (peaks/buoy only; no SSR Loop)
// - kvalitet&mirror=off → `sky` material with kvalitet scene otherwise unchanged
//
// Usage:
//   npm run build && node tools/bench-shader-variants.mjs
//   BENCH_HOST='Apple M5 Pro' BENCH_OUT=docs/shader-variant-bench-m5pro.json node tools/bench-shader-variants.mjs

import { chromium } from 'playwright'
import { once } from 'node:events'
import { writeFile, mkdir } from 'node:fs/promises'
import { createApp } from '../server.mjs'

const FRAMES = Number(process.env.BENCH_FRAMES || 24)
const RUNS = Number(process.env.BENCH_RUNS || 2)
const RAF_DEADLINE_MS = Number(process.env.BENCH_RAF_MS || Math.max(120000, FRAMES * 8000))

const modes = [
  { id: 'kvalitet-ssr', query: 'renderer=webgl&grafikk=kvalitet', expect: 'ssr' },
  { id: 'ytelse-sky', query: 'renderer=webgl&grafikk=ytelse', expect: 'sky' },
  { id: 'kvalitet-mirror-off-sky', query: 'renderer=webgl&grafikk=kvalitet&mirror=off', expect: 'sky' },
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
  scene: 'pond-ready',
  notes:
    'Pond ready screen. Compares specialized water reflection modes without changing resolution or killing visual effects beyond the existing ytelse / mirror=off presets. Expect __LOMMEHOPP_WATER__.reflection to match mode. Absolute ms on SwiftShader are software-bound; prefer M5 Pro for GPU conclusions. Serialize with other GPU benches.',
  modes: {},
}

try {
  for (const mode of modes) {
    const runs = []
    for (let run = 0; run < RUNS; run++) {
      const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
      const errors = []
      page.on('pageerror', (e) => errors.push(String(e.message || e)))
      await page.goto(`${base}/vannsklie.html?${mode.query}`, { waitUntil: 'networkidle', timeout: 120000 })
      await page.waitForFunction(() => window.__LOMMEHOPP_WATER__?.reflection, { timeout: 90000 })
      const water = await page.evaluate(() => ({ ...window.__LOMMEHOPP_WATER__ }))
      if (water.reflection !== mode.expect) {
        throw new Error(`${mode.id}: expected reflection=${mode.expect}, got ${water.reflection}`)
      }
      const sample = await page.evaluate(async (frames) => {
        const deltas = []
        let last = null
        await new Promise((resolve) => {
          let n = 0
          const tick = (t) => {
            if (last != null) deltas.push(t - last)
            last = t
            if (++n >= frames) resolve()
            else requestAnimationFrame(tick)
          }
          requestAnimationFrame(tick)
        })
        const pass = window.__LOMMEHOPP_PASS__ || null
        const ssr = window.__LOMMEHOPP_SSR__ || null
        return {
          deltas,
          water: { ...window.__LOMMEHOPP_WATER__ },
          pass,
          ssr: ssr
            ? { captures: ssr.opaqueStats?.captures ?? ssr.captures, enabled: typeof ssr.enabled === 'function' ? ssr.enabled(1) : null }
            : null,
        }
      }, FRAMES)
      runs.push({
        water: sample.water,
        raf: summarize(sample.deltas),
        pass: sample.pass,
        ssr: sample.ssr,
        errors,
      })
      await page.close()
    }
    report.modes[mode.id] = {
      expect: mode.expect,
      query: mode.query,
      runs,
      rafMedianMs: summarize(runs.map((r) => r.raf.median)).median,
    }
  }
} finally {
  await browser.close()
  app.close()
}

const out = process.env.BENCH_OUT || 'docs/shader-variant-bench.json'
await mkdir(out.replace(/[^/]+$/, '') || '.', { recursive: true })
await writeFile(out, JSON.stringify(report, null, 2) + '\n')
console.log(JSON.stringify(report, null, 2))
console.log('wrote', out)
