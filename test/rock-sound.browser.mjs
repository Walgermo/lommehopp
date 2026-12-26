import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'

async function soundPage(t) {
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
  return page
}

test('Saved mute defers recording loads until the first unmute', async (t) => {
  const page = await soundPage(t)
  const counts = await page.evaluate(async () => {
    Object.assign(localStorage, { sound: 'off', music: 'off' })
    const { assets } = await import('/src/core/assets.js')
    const urls = []
    const load = assets.audio
    assets.audio = (...args) => {
      urls.push(args[0])
      return load(...args)
    }
    const audio = await import('/src/audio.js')
    audio.unlock()
    const muted = urls.length
    audio.toggle()
    const unmuted = urls.length
    audio.toggle()
    audio.toggle()
    return [muted, unmuted, urls.length, new Set(urls).size]
  })
  assert.deepEqual(counts, [0, 8, 8, 8])
})

test('A rock glide stays audible below a crash with voices off and no samples loaded', async (t) => {
  const page = await soundPage(t)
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

test('Trusted menu choices follow mute and leave gameplay controls and proxy clicks silent', async (t) => {
  const page = await soundPage(t)
  await page.evaluate(async () => {
    Object.assign(localStorage, { sound: 'on', music: 'off', voices: 'off' })
    document.body.innerHTML = '<button id="menuButton">Open</button><button id="turnL">Left</button>'
    window.taps = 0
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (!this.loop) window.taps++
      return start.apply(this, args)
    }
    const sound = await import('/src/audio.js')
    document.querySelector('#turnL').onclick = () => sound.unlock(false)
    window.silence = () => sound.toggle(false)
  })
  await page.click('#turnL')
  await page.evaluate(() => document.querySelector('#menuButton').click())
  assert.equal(await page.evaluate(() => window.taps), 0)
  await page.click('#menuButton')
  assert.equal(await page.evaluate(() => window.taps), 2)
  await page.evaluate(() => window.silence())
  await page.click('#menuButton')
  assert.equal(await page.evaluate(() => window.taps), 2)
})

test('A quick restart cancels the gate rebound and delayed podium notes', async (t) => {
  const page = await soundPage(t)
  const tail = await page.evaluate(async () => {
    Object.assign(localStorage, { sound: 'on', voices: 'off', music: 'off' })
    let ctx
    window.AudioContext = class extends OfflineAudioContext {
      constructor() {
        super(2, 48000, 48000)
        ctx = this
      }
    }
    const audio = await import('/src/audio.js')
    audio.unlock(false)
    audio.raceStart(true)
    audio.reward(1)
    const restart = ctx.suspend(0.045)
    const output = ctx.startRendering()
    await restart
    audio.hush()
    await ctx.resume()
    const samples = (await output).getChannelData(0)
    const peak = (row) => row.reduce((v, x) => Math.max(v, Math.abs(x)), 0)
    return [peak(samples.subarray(0, 2200)), peak(samples.subarray(9600))]
  })
  assert.ok(tail[0] > 0.01 && tail[1] < 0.0001, String(tail))
})

// Count non-looping layers only. A held input, network snapshot or film
// position can be presented repeatedly without a new physical contact.
async function monitor(t) {
  const page = await soundPage(t)
  await page.evaluate(() => {
    Object.assign(localStorage, { sound: 'on', voices: 'off', music: 'off' })
    window.AudioContext = class extends OfflineAudioContext {
      constructor() {
        super(2, 48000, 48000)
      }
    }
    const start = AudioBufferSourceNode.prototype.start
    let count = 0
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (!this.loop) count++
      return start.apply(this, args)
    }
    window.measure = (play) => {
      const before = count
      play()
      return count - before
    }
  })
  return page
}

test('A held grab and flickering landing alignment signal only once per flight', async (t) => {
  const page = await monitor(t)
  const counts = await page.evaluate(async () => {
    const { makeAudio } = await import('/src/park/audio.js')
    const { createRun } = await import('/src/park/physics.js')
    const r = createRun()
    const audio = makeAudio()
    audio.music(false)
    audio.unlock()
    r.air = 1
    audio.update(r, 'run')
    function flight(grabbed, ready) {
      Object.assign(r, { grabbed, ready })
      return window.measure(() => audio.update(r, 'run'))
    }
    const changes = [
      flight(true, false),
      flight(true, false),
      flight(true, true),
      flight(true, false),
      flight(true, true),
    ]
    // A cut has its own camera effect. The next identical pose is silent.
    audio.update(r, 'replay', { cut: true })
    changes.push(window.measure(() => audio.update(r, 'replay')))
    return changes
  })
  assert.deepEqual(counts, [2, 0, 1, 0, 0, 0])
})

test('Pond practice resolves the gate, rearms a recovered ski and skips unheard gates on seek or exit', async (t) => {
  const page = await monitor(t)
  const counts = await page.evaluate(async () => {
    const { createAudio } = await import('/src/pond/audio.js')
    const sound = createAudio()
    sound.unlock()
    const r = {
      phase: 'water',
      tick: 10,
      results: [],
      crossings: [],
      s: 60,
      v: 20,
      vx: 0,
      vy: 0,
      roll: 0,
      x: 0,
      trim: 0,
      target: 0.1,
      danger: 0,
    }
    sound.reset(r)
    function play(mode) {
      r.tick++
      return window.measure(() => sound.update(r, mode))
    }
    const changes = [0.61, 0.55, 0.62, 0.21, 0.75].map((danger) => {
      r.danger = danger
      return play('play')
    })
    r.results.push({ hit: false, multiplier: 2 })
    r.crossings.push(0)
    changes.push(play('feedback'), play('feedback'))
    sound.reset()
    sound.seek(r)
    changes.push(play('replay'))
    r.phase = 'splash'
    r.results.push({ hit: true, multiplier: 1 })
    r.crossings.push(3)
    changes.push(play('result'))
    return changes
  })
  assert.deepEqual(counts, [2, 0, 0, 0, 2, 4, 0, 0, 0])
})

test('Rush tracks a late bonus, skim and film splash once, without replaying the podium', async (t) => {
  const page = await monitor(t)
  const counts = await page.evaluate(async () => {
    const { createSound } = await import('/src/rush/sound.js')
    const sound = createSound()
    sound.unlock()
    const course = { length: 1050 }
    const r = {
      id: 1,
      s: 1051,
      x: 0,
      y: 0,
      v: 21,
      vx: 0,
      vy: 0,
      lean: 0,
      air: 0.15,
      finish: null,
      stats: { rocks: 0, splash: 50 },
    }
    const frame = { phase: 'race', round: 1, time: 14, riders: [r], slides: [] }
    const clip = { focusId: 1 }
    function play(time, replay = false) {
      frame.time = time
      return window.measure(() =>
        replay ? sound.review({ frame, clip }, course) : sound.update(frame, 1, course),
      )
    }
    play(14)
    r.closeBonus = { until: 15.28 }
    const changes = [play(14.06), play(14.06)]
    r.skim = 1051
    r.air = 0
    changes.push(play(14.12), play(14.14))
    frame.phase = 'results'
    r.finish = 14300
    play(14.3)
    r.finish = null
    changes.push(play(14.1, true))
    r.finish = 14300
    changes.push(play(14.3, true), play(14.3, true))
    sound.review(null)
    changes.push(play(14.4))
    return changes
  })
  assert.deepEqual(counts, [1, 0, 1, 0, 0, 2, 0, 0])
})

test('Pond route bonus follows the requested colour and the event scoring rules', async (t) => {
  const page = await monitor(t)
  const counts = await page.evaluate(async () => {
    const { createAudio } = await import('/src/pond/audio.js')
    const { courseRun, gatesFor } = await import('/src/pond/physics.js')
    const audio = createAudio()
    audio.unlock()
    function cross(format, bank) {
      const r = courseRun('bay', format)
      const gate = gatesFor(r.course)[1]
      r.phase = 'water'
      r.results.push({ hit: true, center: true, multiplier: 1 })
      r.crossings.push(-2)
      audio.reset(r)
      r.x = bank ? gate.bank.x : gate.x
      r.crossings.push(r.x)
      r.results.push({ hit: true, center: true, multiplier: 1.5 })
      return window.measure(() => audio.update(r, 'play'))
    }
    return [cross('YB', false), cross('YB', true), cross('BY', true), cross('sprint', true)]
  })
  assert.deepEqual(counts, [6, 5, 6, 5])
})

test('Krasj signals the first usable kick even when it charged outside the kick window', async (t) => {
  const page = await monitor(t)
  const counts = await page.evaluate(async () => {
    const { createAudio } = await import('/src/krasj/audio.js')
    const { createRun } = await import('/src/krasj/physics.js')
    const audio = createAudio()
    audio.unlock()
    const r = createRun()
    audio.update(r, 'run')
    function advance(kick, impact = false) {
      r.tick += 2
      r.kick = kick
      if (impact) r.impactAt = r.tick
      return window.measure(() => audio.update(r, 'run'))
    }
    return [advance(0.95), advance(1), advance(1, true), advance(1)]
  })
  assert.deepEqual(counts, [0, 0, 2, 0])
})
