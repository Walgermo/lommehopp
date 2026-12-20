import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'

test('Split race audio follows a passing ski and keeps both splashes through camera and podium cuts', async (t) => {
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
  const mix = await page.evaluate(async () => {
    Object.assign(localStorage, { sound: 'on', voices: 'off', music: 'off' })
    const rate = 48000
    let ctx, seed = 1839
    window.AudioContext = class extends OfflineAudioContext {
      constructor() {
        super(2, rate * 4, rate)
        ctx = this
      }
    }
    Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
    const { createSound } = await import('/src/rush/sound.js')
    const sound = createSound()
    sound.unlock()
    const rider = (id, x, s, v) => ({
      id, x, s, v, vx: 0, y: 0, vy: 0, air: 0.1, lean: 0, finish: null, stats: { splash: 163, rocks: 0 },
    })
    const a = rider('left', 0, 1060, 8)
    const b = rider('right', 3, 1059, 23)
    const frame = { phase: 'race', riders: [a, b], slides: [], round: 1 }
    function play(at, focus) {
      frame.time = 28 + at
      sound.update(frame, focus, { length: 1050 }, true)
    }
    play(0, 'left')
    const pass = ctx.suspend(0.15)
    const skim = ctx.suspend(0.55)
    const first = ctx.suspend(1)
    const second = ctx.suspend(1.8)
    const pause = ctx.suspend(2.3)
    const resume = ctx.suspend(2.8)
    const mute = ctx.suspend(3.4)
    const output = ctx.startRendering()
    await pass
    b.s = 1061
    play(0.15, 'left')
    await ctx.resume()
    await skim
    Object.assign(a, { skim: 1062, lean: 0.9, air: 0, v: 23 })
    play(0.55, 'left')
    await ctx.resume()
    await first
    Object.assign(a, { finish: 29000, skim: 0 })
    play(1, 'right')
    await ctx.resume()
    await second
    b.finish = 29800
    frame.phase = 'results'
    play(1.8, 'left')
    await ctx.resume()
    await pause
    sound.pause(true)
    const stored = localStorage.sound
    document.dispatchEvent(new Event('visibilitychange'))
    await ctx.resume()
    await resume
    sound.pause(false)
    await ctx.resume()
    await mute
    sound.mute(true)
    sound.pause(true)
    sound.pause(false)
    await ctx.resume()
    const audio = await output
    const rms = (time, channel = 0) => {
      const data = audio.getChannelData(channel).subarray(rate * time, rate * (time + 0.09))
      return Math.sqrt(data.reduce((sum, v) => sum + v * v, 0) / data.length)
    }
    return {
      passL: rms(0.16), passR: rms(0.16, 1), sprayL: rms(0.72), sprayR: rms(0.72, 1),
      firstL: rms(1.01), firstR: rms(1.01, 1), secondL: rms(1.81), secondR: rms(1.81, 1),
      stored, paused: rms(2.65), resumed: rms(3.03), muted: rms(3.65),
      peak: audio.getChannelData(0).reduce((m, v) => Math.max(Math.abs(v), m), 0),
    }
  })
  assert.ok(mix.passR > mix.passL * 1.2)
  assert.ok(mix.sprayL > mix.sprayR)
  assert.ok(mix.firstL > 0.09 && mix.firstL > mix.firstR)
  assert.ok(mix.secondR > 0.09 && mix.secondR > mix.secondL)
  assert.equal(mix.stored, 'on')
  assert.ok(mix.paused < 0.0001 && mix.resumed > 0.01)
  assert.ok(mix.muted < 0.0001 && mix.peak < 1)
})
