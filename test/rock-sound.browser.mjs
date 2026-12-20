import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'

test('A rock glide stays audible below a crash with voices off and no samples loaded', async (t) => {
  const server = await createServer({
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { host: '127.0.0.1', port: 0, hmr: false },
  })
  t.after(() => server.close())
  await server.listen()
  const browser = await chromium.launch({ channel: 'chrome' })
  t.after(() => browser.close())
  const page = await browser.newPage()
  await page.route('**/probe', (r) => r.fulfill({ contentType: 'text/html', body: '<body></body>' }))
  await page.route('**/*.mp3', (r) => r.abort())
  await page.goto(server.resolvedUrls.local[0] + 'probe')
  const { glide, crash, tail, peak } = await page.evaluate(async () => {
    Object.assign(localStorage, { sound: 'on', voices: 'off', music: 'off' })
    const rate = 48000
    let ctx
    window.AudioContext = class extends OfflineAudioContext {
      constructor() {
        super(2, rate, rate)
        ctx = this
      }
    }
    // Force a long noise-bed offset. Applying this to a short strike used to silence it.
    let seed = 293149
    Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
    const audio = await import('/src/audio.js')
    audio.unlock(false)
    audio.rockGlide(0.5, 0.4)
    const pause = ctx.suspend(0.5)
    const output = ctx.startRendering()
    await pause
    audio.hit(
      { tick: 583, x: -6 },
      {
        hit: [0, 0, 'rock'],
        normal: { x: 0 },
        speed: 24,
        impact: 20,
        separate: true,
      },
    )
    await ctx.resume()
    const data = (await output).getChannelData(0)
    function rms(start) {
      const window = data.subarray(rate * start, rate * start + rate / 10)
      return Math.sqrt(window.reduce((sum, v) => sum + v * v, 0) / window.length)
    }
    return {
      glide: rms(0),
      crash: rms(0.5),
      tail: rms(0.9),
      peak: data.reduce((m, v) => Math.max(m, Math.abs(v)), 0),
    }
  })
  assert.ok(glide > 0.003)
  assert.ok(crash > glide * 3)
  assert.ok(tail < glide / 10)
  assert.ok(peak < 1)
})
