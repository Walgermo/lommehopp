#!/usr/bin/env node
// Count shader compiles and pipeline links that happen AFTER each mode's
// loading state, while a scripted run walks every named debug scene (start,
// carve, air, crash, fall, finish, water entry, wake, ...). Each of those is
// a hitch a player would feel mid-run. Target: zero.
//
//   npm run build && node tools/check-compiles.mjs
//   GAME_DIST=/tmp/base/dist COMPILE_OUT=docs/compile-check-before.json node tools/check-compiles.mjs
//   MODES=race,pond TIER=ultra node tools/check-compiles.mjs
//
// Counting hooks the browser API, not the game: WebGL2 compileShader /
// linkProgram and WebGPU createShaderModule / create*Pipeline(Async), so a
// build without the in-game counters (the base commit) is measured the same
// way. Runs here on SwiftShader (WebGL backend); pass RENDERER=webgpu on a
// machine with a GPU.

import { chromium } from 'playwright'
import { once } from 'node:events'
import { writeFile, mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'
import { createApp } from '../server.mjs'

const TIER = process.env.TIER || 'kvalitet'
const RENDERER = process.env.RENDERER || 'webgl'
const WEATHER = process.env.WEATHER || 'sol'
const SIZE = (process.env.VIEWPORT || '640x360').split('x').map(Number)

// path, extra query, scenes to walk (null = every scene the mode lists)
const MODES = {
  race: ['/', '', null],
  jump: ['/', 'hopp', null],
  fri: ['/', 'fri=123456', null],
  pond: ['/vannsklie.html', '', null],
  park: ['/triksparken.html', '', null],
  krasj: ['/krasj.html', '', null],
  hytta: ['/hytta.html', '', null],
}
const selected = (process.env.MODES || Object.keys(MODES).join(',')).split(',')

function countCompiles() {
  const counts = { shaders: 0, programs: 0, pipelines: 0, modules: 0 }
  window.__COMPILE_COUNTS__ = counts
  const wrap = (proto, key, field) => {
    const original = proto?.[key]
    if (typeof original !== 'function') return
    proto[key] = function (...args) {
      counts[field]++
      return original.apply(this, args)
    }
  }
  wrap(globalThis.WebGL2RenderingContext?.prototype, 'compileShader', 'shaders')
  wrap(globalThis.WebGL2RenderingContext?.prototype, 'linkProgram', 'programs')
  wrap(globalThis.GPUDevice?.prototype, 'createShaderModule', 'modules')
  for (const key of [
    'createRenderPipeline',
    'createRenderPipelineAsync',
    'createComputePipeline',
    'createComputePipelineAsync',
  ])
    wrap(globalThis.GPUDevice?.prototype, key, 'pipelines')
}

const app = createApp({ dbPath: ':memory:', dist: process.env.GAME_DIST || 'dist' })
app.listen(0, '127.0.0.1')
await once(app, 'listening')
const base = 'http://127.0.0.1:' + app.address().port
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--mute-audio', '--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--use-angle=swiftshader'],
})

const report = {
  when: new Date().toISOString(),
  host: process.env.BENCH_HOST || 'cloud container, SwiftShader software rendering (no GPU)',
  dist: process.env.GAME_DIST || 'dist',
  renderer: RENDERER,
  tier: TIER,
  weather: WEATHER,
  viewport: SIZE.join('x'),
  notes:
    'Counts are browser-level shader compiles / program links. "loading" covers page load until the mode reports ready; "afterReady" covers the scripted walk through every named debug scene with the draw loop held. Each afterReady link is a mid-run compile.',
  modes: {},
}

const sub = (a, b) => Object.fromEntries(Object.keys(a).map((k) => [k, a[k] - b[k]]))

try {
  for (const name of selected) {
    const [path, extra, only] = MODES[name]
    const page = await browser.newPage({ viewport: { width: SIZE[0], height: SIZE[1] } })
    const errors = []
    page.on('pageerror', (e) => errors.push(String(e.message || e)))
    await page.addInitScript(countCompiles)
    await page.addInitScript(() => {
      localStorage.sound = 'off'
      localStorage.music = 'off'
      localStorage.nick = 'Bench'
    })
    const query = `?renderer=${RENDERER}&debug=1&grafikk=${TIER}&vaer=${WEATHER}${extra ? '&' + extra : ''}`
    const started = Date.now()
    await page.goto(base + path + query, { waitUntil: 'domcontentloaded', timeout: 120000 })
    await page.waitForFunction(() => window.__GAME__?.ready, null, { timeout: 600000, polling: 250 })
    const loadMs = Date.now() - started
    const loading = await page.evaluate(() => ({ ...window.__COMPILE_COUNTS__ }))
    const scenes = only ?? (await page.evaluate(() => window.__GAME__.scenes))
    const steps = []
    await page.evaluate(() => window.__GAME__.setPaused(true))
    for (const scene of scenes) {
      const before = await page.evaluate(() => ({ ...window.__COMPILE_COUNTS__ }))
      try {
        await page.evaluate((s) => window.__GAME__.setScene(s), scene)
      } catch (error) {
        steps.push({ scene, error: String(error.message || error).slice(0, 200) })
        continue
      }
      const after = await page.evaluate(() => ({ ...window.__COMPILE_COUNTS__ }))
      const step = { scene, ...sub(after, before) }
      // Builds with src/gpu/compile-stats.js also name what was linked.
      if (step.programs || step.pipelines) {
        const names = await page.evaluate(
          (n) => window.__LOMMEHOPP_COMPILES__?.recent.slice(-n),
          step.programs + step.pipelines,
        )
        if (names) step.linked = names
      }
      steps.push(step)
    }
    const end = await page.evaluate(() => ({ ...window.__COMPILE_COUNTS__ }))
    const afterReady = sub(end, loading)
    const prewarm = await page.evaluate(() => window.__LOMMEHOPP_PREWARM__ ?? null)
    report.modes[name] = {
      url: path + query,
      loadMs,
      loading,
      afterReady,
      steps,
      prewarm,
      errors: errors.slice(0, 6),
    }
    console.log(
      name,
      'load',
      loadMs,
      'ms',
      JSON.stringify(loading),
      'after ready',
      JSON.stringify(afterReady),
    )
    await page.close()
  }
} finally {
  await browser.close()
  app.close()
}

const out = process.env.COMPILE_OUT || 'artifacts/compile-check.json'
await mkdir(dirname(out), { recursive: true })
await writeFile(out, JSON.stringify(report, null, 2) + '\n')
console.log('Wrote', out)
