// Run after npm run build, on the target Mac with Chrome installed.
// REPEATS=3 node tools/bench-hytta.mjs ultra metal
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { chromium } from 'playwright'
import { createApp } from '../server.mjs'

const app = createApp({ dbPath: ':memory:', dist: process.cwd() + '/dist' })
app.listen(0, '127.0.0.1')
await once(app, 'listening')
const uncapped = process.env.UNCAPPED === '1'
const args = ['--mute-audio']
if (uncapped) args.push('--disable-frame-rate-limit', '--disable-gpu-vsync')
const browser = await chromium.launch({ channel: 'chrome', args })
const profiles = process.argv.slice(2)
const repeats = Number(process.env.REPEATS || 2)
const width = Number(process.env.WIDTH || 1512)
const height = Number(process.env.HEIGHT || 982)
const quantile = (a, p) => a.slice().sort((a, b) => a - b)[Math.floor(p * (a.length - 1))]
try {
  const cdp = await browser.newBrowserCDPSession()
  const { gpu } = await cdp.send('SystemInfo.getInfo')
  console.log(
    JSON.stringify({
      browser: browser.version(),
      uncapped,
      device: gpu.devices[0].deviceString,
      renderer: gpu.auxAttributes.glRenderer,
      webgpu: gpu.featureStatus.webgpu,
    }),
  )
  for (const profile of profiles.length ? profiles : ['ultra', 'metal']) {
    const page = await browser.newPage({
      viewport: { width, height },
      deviceScaleFactor: 2,
      reducedMotion: 'no-preference',
    })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => {
      if (m.type() === 'error' || /validation error|device lost/i.test(m.text()))
        errors.push(m.text().slice(0, 200))
    })
    page.on('response', (r) => {
      if (r.status() >= 400) errors.push(r.url())
    })
    // Count timestamps when the queue completes as well as browser callbacks.
    await page.addInitScript(() => {
      const submit = GPUQueue.prototype.submit
      GPUQueue.prototype.submit = function (...args) {
        window.drawQueue = this
        return submit.apply(this, args)
      }
    })
    const [mode, density] = profile.split('/')
    await page.goto(
      'http://127.0.0.1:' +
        app.address().port +
        '/hytta.html?renderer=webgpu&grafikk=' +
        (mode === 'extreme' ? 'metal&stress=1' : mode) +
        (density ? '&debug=1&debris=' + density : ''),
    )
    await page.waitForFunction(() => window.__GAME__?.ready)
    const config = await page.evaluate(async () => {
      const canvas = document.querySelector('#view')
      const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' })
      return {
        tier: canvas.dataset.graphicsTier,
        backend: __GAME__.perf.backend,
        vendor: adapter.info.vendor,
        software: adapter.info.isFallbackAdapter,
        buffer: [canvas.width, canvas.height],
        targets: __GAME__.state.targets,
      }
    })
    console.log(JSON.stringify({ profile, ...config }))
    assert.equal(config.backend, 'webgpu')
    assert.equal(config.tier, mode)
    assert.ok(!config.software)
    if (process.env.HEAVY === '1') {
      await page.click('#benchmark')
      await page.waitForFunction(() => window.__GAME__.state.phase === 'replay')
      await page.waitForFunction(() => window.__GAME__.state.phase === 'ready', null, { timeout: 120000 })
      const heavy = await page.evaluate(() => window.__GAME__.state.benchmark)
      assert.equal(heavy.length, 2)
      assert.equal(heavy[0].score, heavy[1].score)
      if (mode === 'metal' || mode === 'extreme') assert.equal(heavy[0].broken, 533)
      const points = await page.locator('#testPoints').textContent()
      await page.click('#closeBench')
      assert.equal(
        await page.evaluate(
          () => localStorage.getItem('hytta.metal.best') ?? localStorage.getItem('hytta.launch.best'),
        ),
        null,
      )
      console.log(JSON.stringify({ profile, heavy, points }))
    }
    let reference
    for (let run = 0; run <= repeats; run++) {
      await page.click(run === 0 ? '#drop' : '#again')
      if (process.env.KEY) await page.keyboard.down(process.env.KEY)
      const { frames, state, memory } = await page.evaluate(
        () =>
          new Promise((resolve) => {
            const frames = []
            const guard = setTimeout(() => resolve({ frames: [], state: null }), 60000)
            let last
            function frame(t) {
              const g = window.__GAME__
              const { phase, s, finishAt, shot } = g.state
              if (phase === 'result')
                return drawQueue.onSubmittedWorkDone().then(() => {
                  clearTimeout(guard)
                  resolve({ frames, state: g.state, memory: g.perf.memory.total })
                })
              if (last && s >= 18 && !finishAt) {
                const { triangles, drawCalls } = g.perf.render
                const row = [t - last, triangles, drawCalls, shot, performance.now()]
                frames.push(row)
                drawQueue.onSubmittedWorkDone().then(() => row.push(performance.now()))
              }
              last = t
              requestAnimationFrame(frame)
            }
            requestAnimationFrame(frame)
          }),
      )
      assert.deepEqual(errors, [])
      assert.ok(frames.length > 1, 'Hytta never reached its result screen')
      const line = [state.score, state.broken, state.tick]
      reference ??= line
      assert.deepEqual(line, reference)
      const wide = frames.filter((f) => f[3] === 'wide')
      const gpuFps = (rows) =>
        rows.length < 2 ? null : +((1000 * (rows.length - 1)) / (rows.at(-1)[5] - rows[0][5])).toFixed(1)
      const times = frames.map((f) => f[0]),
        tris = frames.map((f) => f[1])
      const mean = (a) => a.reduce((sum, x) => sum + x, 0) / a.length
      const fps = (a) => +(1000 / mean(a)).toFixed(1)
      console.log(
        JSON.stringify({
          profile,
          run,
          frames: frames.length,
          fps: fps(times),
          gpuFps: gpuFps(frames),
          wideGPU: gpuFps(wide),
          lag: +quantile(
            frames.map((r) => r[5] - r[4]),
            0.95,
          ).toFixed(1),
          wideFps: fps(wide.map((x) => x[0])),
          wideTri: Math.round(mean(wide.map((x) => x[1]))),
          p95: +quantile(times, 0.95).toFixed(2),
          p99: +quantile(times, 0.99).toFixed(2),
          slowPct: +((100 * times.filter((x) => x > 33.5).length) / times.length).toFixed(1),
          worstSecond: Math.min(
            ...times.map((_, i) => {
              let j = i,
                ms = 0
              while (j < times.length && ms < 999) ms += times[j++]
              return ms >= 999 ? j - i : Infinity
            }),
          ),
          meanTri: Math.round(mean(tris)),
          peakTri: Math.max(...tris),
          draws: Math.max(...frames.map((f) => f[2])),
          MB: Math.round(memory / 1e6),
          line,
        }),
      )
    }
    await page.close()
  }
} finally {
  await browser.close()
  app.close()
}
