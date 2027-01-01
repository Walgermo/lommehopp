// Named active-play windows. Build each revision with the same src/gpu/bench.js.
// BUILDS=dist-a,dist-b MODES=pond,krasj BACKENDS=webgpu,webgl node tools/bench-scenes.mjs
import { chromium } from 'playwright'
import { once } from 'node:events'
import { mkdir, writeFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { attachRush } from '../rooms.mjs'
import { createApp } from '../server.mjs'

const env = process.env
const out = env.BENCH_OUT || 'artifacts/bench-scenes'
const builds = (env.BUILDS || 'dist').split(',')
const runs = Number(env.RUNS || 5)
const warmup = Number(new URLSearchParams(env.BENCH_QUERY).get('benchWarmup') ?? 30)
const [width, height] = (env.VIEWPORT || '1280x720').split('x').map(Number)
const shots = {
  race: ['/', 'active-play'],
  jump: ['/?hopp', 'active-play'],
  fri: ['/?fri=123456', 'crest'],
  pond: ['/vannsklie.html', 'entry'],
  park: ['/triksparken.html', 'approach'],
  krasj: ['/krasj.html', 'bridge'],
  hytta: ['/hytta.html', 'impact'],
  metal: ['/hytta.html', 'impact'],
  rush: ['/fjordrush.html', 'race'],
}
const modes = env.MODES?.split(',') || Object.keys(shots)
await mkdir(out, { recursive: true })
const browser = await chromium.launch({
  channel: 'chrome',
  headless: env.HEADLESS !== '0',
  args: [
    '--mute-audio',
    '--ignore-gpu-blocklist',
    '--enable-unsafe-webgpu',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
    ...(env.PACED ? [] : ['--disable-gpu-vsync', '--disable-frame-rate-limit']),
  ],
})
const servers = []
async function open(build, mode, backend) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 })
  const errors = [],
    workers = []
  const detailAssets = []
  page.on('response', (response) => {
    const path = new URL(response.url()).pathname
    if (!/(?:probe-.*\.bin|_relief\.webp|scuffed\.webp|light\.wasm)$/.test(path)) return
    if (!response.ok()) errors.push(path + ' returned ' + response.status())
    else detailAssets.push(path)
  })
  page.on('worker', (w) => workers.push(w.url()))
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('Failed to load resource'))
      errors.push(m.text().slice(0, 500))
  })
  await page.addInitScript(() => {
    Object.assign(localStorage, { sound: 'off', music: 'off', nick: 'Bench' })
    let seed = 34
    Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  })
  // Count traffic separately from timing runs. Ignore setup and warmup.
  if (env.UPLOADS)
    await page.addInitScript((skip) => {
      if (!globalThis.GPUQueue) return
      for (const op of ['writeBuffer', 'writeTexture']) {
        const original = GPUQueue.prototype[op]
        GPUQueue.prototype[op] = function (...args) {
          const bench = window.__LOMMEHOPP_BENCH__
          if (bench?.phase === 'running' && bench.frame >= skip - 1) {
            const buffer = op === 'writeBuffer'
            const data = args[buffer ? 2 : 1]
            const size = buffer
              ? (args[4] ?? data.length ?? data.byteLength) * (data.BYTES_PER_ELEMENT ?? 1)
              : data.byteLength
            const capacity = buffer ? args[0].size : data.byteLength
            const key = op + '-' + capacity
            const entry = (window.uploads[key] ??= { calls: 0, bytes: 0 })
            entry.calls++
            entry.bytes += size
          }
          return original.apply(this, args)
        }
      }
    }, warmup)
  // Pin the daily course without altering performance.now or the simulation clock.
  if (mode === 'rush')
    await page.addInitScript(() => {
      window.Date = class extends Date {
        constructor(...args) {
          super(...(args.length ? args : ['2027-01-01T12:00:00Z']))
        }
      }
    })
  const [path, defaultScene] = shots[mode]
  const scene = env.SCENE || defaultScene
  const tier = mode === 'metal' ? 'metal' : env.TIER || 'kvalitet'
  const url = new URL(path, 'http://127.0.0.1:' + servers[build].address().port)
  const query = {
    debug: 1,
    bench: 1,
    benchIdle: 1,
    benchWait: 1,
    benchScene: scene,
    benchWarmup: warmup,
    benchFrames: env.FRAMES || 150,
    grafikk: tier,
    vaer: env.WEATHER || 'sol',
    gpuStamp: env.GPU_STAMP || 0,
    renderer: backend,
  }
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value)
  for (const [key, value] of new URLSearchParams(env.BENCH_QUERY)) url.searchParams.set(key, value)
  for (const [key, value] of new URLSearchParams(env['QUERY_' + build])) url.searchParams.set(key, value)
  if (url.pathname === '/') url.hash = 'fortsett'
  const start = Date.now()
  await page.goto(url.href, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(
    () => window.__GAME__?.ready && window.__LOMMEHOPP_BENCH__?.runScene != null,
    null,
    { timeout: 90000 },
  )
  const loadMs = Date.now() - start
  await page.evaluate(() => window.__GAME__.setPaused(true))
  const name = env.LABELS?.split(',')[build] || basename(builds[build])
  if (env.CAPTURE && env.CAPTURE !== 'end') {
    await page.evaluate((s) => window.__GAME__.setScene(s), scene)
    await page.screenshot({ path: out + '/' + name + '-' + mode + '-' + backend + '.png' })
  }
  let profiler
  if (env.PROFILE) {
    profiler = await page.context().newCDPSession(page)
    await profiler.send('Profiler.enable')
    await profiler.send('Profiler.setSamplingInterval', { interval: 500 })
  }
  return { page, name, errors, loadMs, scene, tier, workers, profiler, detailAssets }
}
try {
  for (const dist of builds) {
    const server = createApp({ dbPath: ':memory:', dist })
    if (modes.includes('rush')) attachRush(server)
    servers.push(server)
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
  }
  for (const backend of (env.BACKENDS || 'webgpu,webgl').split(','))
    for (const mode of modes) {
      if (mode === 'metal' && backend !== 'webgpu') continue
      const pages = [],
        results = []
      for (let i = 0; i < builds.length; i++) pages.push(await open(i, mode, backend))
      for (let i = 0; i < runs; i++)
        for (const { page, name, errors, loadMs, scene, tier, workers, profiler, detailAssets } of i % 2
          ? [...pages].reverse()
          : pages) {
          await page.bringToFront()
          if (env.UPLOADS)
            await page.evaluate(() => {
              window.uploads = {}
            })
          if (profiler) await profiler.send('Profiler.start')
          const {
            initial,
            end,
            result: r,
          } = await page.evaluate(() =>
            Promise.race([
              window.__LOMMEHOPP_BENCH__.runScene(),
              new Promise((_, reject) => setTimeout(() => reject(Error('scene stalled')), 90000)),
            ]),
          )
          if (profiler) {
            const { profile } = await profiler.send('Profiler.stop')
            await writeFile(
              out + '/' + name + '-' + mode + '-' + backend + '-' + i + '.cpuprofile',
              JSON.stringify(profile),
            )
          }
          if (env.CAPTURE && i === 0)
            await page.screenshot({ path: out + '/' + name + '-' + mode + '-' + backend + '-end.png' })
          const ok =
            !errors.length &&
            r.backend === backend &&
            !r.undrawn &&
            r.buffers.length === 1 &&
            r.buffers[0] === width + 'x' + height &&
            r.phases.every((p) => ['run', 'play', 'race'].includes(p)) &&
            (end.tick ?? end.rider?.s) > (initial.tick ?? initial.rider?.s) &&
            (r.tier ?? ['ytelse', 'kvalitet', 'ultra'][initial.tier]) === tier
          const light = await page.evaluate(() => window.__LOMMEHOPP_TRACED__)
          results.push({
            name,
            mode,
            scene,
            loadMs,
            initial,
            end,
            result: r,
            ok,
            errors,
            workers: [...workers],
            detailAssets: [...detailAssets],
            uploads: env.UPLOADS ? await page.evaluate(() => window.uploads) : undefined,
            paced: Boolean(env.PACED),
            light,
          })
          console.log(
            mode,
            backend,
            name,
            i + 1,
            r.intervalMs.p50,
            r.intervalMs.p95,
            r.intervalMs.p99,
            r.triangles.p50,
            r.compileHitches,
            ok ? 'ok' : [r.phases, r.tier, r.buffers, r.undrawn, errors.slice(0, 2)],
          )
          await writeFile(out + '/' + mode + '-' + backend + '.json', JSON.stringify(results, null, 2))
          if (!ok) process.exitCode = 1
        }
      for (const { page } of pages) await page.close()
    }
} finally {
  await browser.close()
  for (const server of servers) server.close()
}
