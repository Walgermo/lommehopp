#!/usr/bin/env node
// Scripted, deterministic frame benchmarks for every mode and quality tier.
//
//   npm run build && node tools/bench-run.mjs
//   MODES=race,pond TIERS=ytelse,ultra FRAMES=300 node tools/bench-run.mjs
//   BENCH_RENDERER=webgpu BENCH_HOST='Apple M5 Pro' HEADLESS=0 GPU_STAMP=1 \
//     BENCH_OUT=docs/bench-run-m5pro.json node tools/bench-run.mjs
//   IDLE=1 node tools/bench-run.mjs   # idle start screens (no script)
//   BENCH_QUERY='realism=-traced' node tools/bench-run.mjs   # A/B a feature
//
// Each page opens with ?bench=1 (src/gpu/bench.js): a virtual clock advances
// game time by exactly one 60 Hz step per frame, the mode's fixed script
// starts the run, and per-frame CPU time (rAF callbacks: script + render
// submission), real frame interval, draw calls, triangles, pipelines created
// and (GPU_STAMP=1, WebGPU) GPU render time are collected in the page. This
// tool adds the JS allocation rate from Chrome's sampling heap profiler over
// the same frames, and Chrome flags that uncap frame pacing on desktop.
// See docs/performance.md for how to read the output.
//
// GAME_DIST=<dir> benchmarks another build (e.g. the base commit with only
// the measurement layer applied) for before/after comparisons.

import { chromium } from 'playwright'
import { once } from 'node:events'
import { writeFile, mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'
import { createApp } from '../server.mjs'

const PATHS = {
  race: '/',
  jump: '/?hopp',
  fri: '/?fri=123456',
  pond: '/vannsklie.html',
  park: '/triksparken.html',
  krasj: '/krasj.html',
  hytta: '/hytta.html',
  rush: '/fjordrush.html',
}
const list = (value, fallback) =>
  (value || fallback)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
const modes = list(process.env.MODES, Object.keys(PATHS).join(','))
const tiers = list(process.env.TIERS, 'kvalitet')
const FRAMES = Number(process.env.FRAMES || 120)
const WARMUP = Number(process.env.WARMUP || 20)
const RENDERER = process.env.BENCH_RENDERER || 'webgl'
const [width, height] = (process.env.VIEWPORT || '960x540').split('x').map(Number)
const HEADLESS = process.env.HEADLESS !== '0'
const SAMPLING = Number(process.env.ALLOC_SAMPLING || 8192)

// GAME_URL benchmarks a running server instead (e.g. `npx vite --port 5314`,
// whose unbundled sources give readable allocation sites).
let app = null
let base = process.env.GAME_URL?.replace(/\/$/, '')
if (!base) {
  app = createApp({ dbPath: ':memory:', dist: process.env.GAME_DIST || 'dist' })
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
  base = 'http://127.0.0.1:' + app.address().port
}

const browser = await chromium.launch({
  channel: process.env.BENCH_CHANNEL || 'chrome',
  headless: HEADLESS,
  args: [
    '--mute-audio',
    // Uncapped frame pacing on desktop Chrome: rAF is not held to vsync.
    '--disable-gpu-vsync',
    '--disable-frame-rate-limit',
    '--enable-unsafe-webgpu',
    '--ignore-gpu-blocklist',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
    '--enable-precise-memory-info',
  ],
})

const report = {
  when: new Date().toISOString(),
  host: process.env.BENCH_HOST || 'cloud container: SwiftShader software rendering, no GPU',
  softwareRendering: !process.env.BENCH_HOST,
  dist: process.env.GAME_DIST || 'dist',
  renderer: RENDERER,
  viewport: [width, height],
  frames: FRAMES,
  warmup: WARMUP,
  notes:
    'Per-frame CPU time is the sum of rAF callbacks (game script + render submission) on the real clock while game time advances 1/60 s per frame. allocKBPerFrame comes from the sampling heap profiler (objects collected by GC included) over warmup + measured frames. On SwiftShader every number includes software rasterisation on the CPU and says nothing about a real GPU; compare builds on the same machine only.',
  runs: [],
}

// Allocation sites, attributed to the nearest game frame (library code such
// as three.js math is charged to the game function that called it).
const library = /node_modules|three[.\w-]*\.js|GLTFLoader/
function topAllocators(profile, n = 10) {
  const bySite = new Map()
  let total = 0
  const visit = (node, site) => {
    total += node.selfSize
    const { functionName, url, lineNumber } = node.callFrame
    if (url && !library.test(url)) {
      const file = url.replace(/^.*\/(assets|src)\//, '').replace(/\?.*$/, '')
      site = (functionName || '(anonymous)') + ' ' + file + ':' + (lineNumber + 1)
    }
    const key = site ?? (functionName || '(root)')
    bySite.set(key, (bySite.get(key) ?? 0) + node.selfSize)
    for (const child of node.children) visit(child, site)
  }
  visit(profile.head, null)
  const top = [...bySite].sort((a, b) => b[1] - a[1]).slice(0, n)
  return { total, top: top.map(([where, bytes]) => ({ where, kb: Math.round(bytes / 1024) })) }
}

try {
  for (const mode of modes)
    for (const tier of tiers) {
      const page = await browser.newPage({ viewport: { width, height } })
      const errors = []
      page.on('pageerror', (e) => errors.push(String(e.message || e)))
      await page.addInitScript(() => {
        localStorage.sound = 'off'
        localStorage.music = 'off'
        localStorage.nick = 'Bench'
      })
      const path = PATHS[mode]
      const query =
        `bench=1&benchWait=1&benchFrames=${FRAMES}&benchWarmup=${WARMUP}&renderer=${RENDERER}` +
        `&grafikk=${tier}&vaer=sol${process.env.GPU_STAMP === '1' ? '&gpuStamp=1' : ''}` +
        (process.env.IDLE === '1' ? '&benchIdle=1' : '') +
        // Extra query for A/B runs, e.g. BENCH_QUERY='realism=-traced'.
        (process.env.BENCH_QUERY ? '&' + process.env.BENCH_QUERY : '')
      // #fortsett skips the main game's welcome screen (a returning player).
      const url =
        path +
        (path.includes('?') ? '&' : '?') +
        query +
        (path.startsWith('/?') || path === '/' ? '#fortsett' : '')
      const started = Date.now()
      let run
      try {
        await page.goto(base + url, { waitUntil: 'domcontentloaded', timeout: 120000 })
        await page.waitForFunction(() => window.__GAME__?.ready && window.__LOMMEHOPP_BENCH__, null, {
          timeout: 900000,
          polling: 250,
        })
        const loadMs = Date.now() - started
        const cdp = await page.context().newCDPSession(page)
        await cdp.send('HeapProfiler.enable')
        await cdp.send('HeapProfiler.collectGarbage')
        await cdp.send('HeapProfiler.startSampling', {
          samplingInterval: SAMPLING,
          includeObjectsCollectedByMajorGC: true,
          includeObjectsCollectedByMinorGC: true,
        })
        await page.evaluate(() => (window.__BENCH_GO__ = true))
        await page.waitForFunction(() => window.__LOMMEHOPP_BENCH__.done, null, {
          timeout: 3600000,
          polling: 500,
        })
        const { profile } = await cdp.send('HeapProfiler.stopSampling')
        const result = await page.evaluate(() => window.__LOMMEHOPP_BENCH__.result)
        const alloc = topAllocators(profile)
        run = {
          ...result,
          mode,
          tier,
          loadMs,
          allocKBPerFrame: Math.round(alloc.total / 1024 / (FRAMES + WARMUP)),
          topAllocators: alloc.top,
          errors: errors.slice(0, 6),
        }
      } catch (error) {
        run = { mode, tier, error: String(error.message || error).slice(0, 300), errors: errors.slice(0, 6) }
      }
      report.runs.push(run)
      console.log(
        mode,
        tier,
        run.error ??
          `cpu p50 ${run.cpuMs?.p50} p95 ${run.cpuMs?.p95} p99 ${run.cpuMs?.p99} max ${run.cpuMs?.max} ms, ` +
            `hitches ${run.compileHitches}, alloc ${run.allocKBPerFrame} KB/frame, calls ${run.drawCalls?.p50}, ` +
            `tris ${run.triangles?.p50}, shadow maps/100 frames ${run.shadowMapRendersPer100Frames ?? '-'}`,
      )
      await page.close()
    }
} finally {
  await browser.close()
  app?.close()
}

const out = process.env.BENCH_OUT || 'artifacts/bench-run.json'
await mkdir(dirname(out), { recursive: true })
await writeFile(out, JSON.stringify(report, null, 2) + '\n')
console.log('Wrote', out)
