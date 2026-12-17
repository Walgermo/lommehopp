// Sample the real Web Audio output inside Chrome, before the muted speakers.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { chromium } from 'playwright'
import { createApp } from '../server.mjs'

const app = createApp({ dbPath: ':memory:', dist: process.env.GAME_DIST })
app.listen(0, '127.0.0.1')
await once(app, 'listening')
const base = 'http://127.0.0.1:' + app.address().port
let browser
try {
  browser = await chromium.launch({
    channel: 'chrome',
    args: ['--mute-audio', '--autoplay-policy=user-gesture-required'],
  })
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('**/*', (route) =>
    route
      .request()
      .url()
      .startsWith(base + '/')
      ? route.continue()
      : route.abort(),
  )
  await page.addInitScript(() => {
    localStorage.nick = 'Testlyd'
    window.tracks = []
    const meters = {}
    const connect = AudioNode.prototype.connect
    AudioNode.prototype.connect = function (dest, ...args) {
      if (this instanceof MediaElementAudioSourceNode) tracks.push(this.mediaElement)
      if (dest instanceof AudioDestinationNode || this instanceof DynamicsCompressorNode) {
        const meter = this.context.createAnalyser()
        meters[dest instanceof AudioDestinationNode ? 'main' : 'fx'] = meter
        connect.call(this, meter)
      }
      return connect.call(this, dest, ...args)
    }
    window.peak = (key) => {
      const meter = meters[key]
      if (!meter) return null
      const samples = new Float32Array(meter.fftSize)
      meter.getFloatTimeDomainData(samples)
      return Math.max(...samples.map(Math.abs))
    }
  })
  const audible = () =>
    page.waitForFunction(
      () => tracks.length === 1 && !tracks[0].paused && tracks[0].currentTime > 33.3 && peak('main') > 0.001,
    )
  const silent = () => page.waitForFunction(() => tracks[0].paused && peak('main') === 0)
  const effectsOnly = () =>
    page.waitForFunction(() => tracks[0].paused && peak('fx') > 0.001 && peak('main') > 0.001)

  await page.goto(base + '/triksparken.html')
  await page.waitForSelector('#drop:enabled')
  assert.deepEqual(await page.evaluate(() => [tracks.length, peak('main')]), [0, null])
  await page.click('#drop')
  await page.waitForSelector('body[data-phase=run]')
  await audible()
  await page.click('#music')
  await effectsOnly()
  await page.click('#music')
  await audible()
  await page.click('#pause')
  await silent()
  await page.click('#resume')
  await audible()

  await page.waitForSelector('#results[open]', { timeout: 90000 })
  // After the result chime dies away only the music should remain.
  await page.waitForFunction(() => peak('fx') < 0.00001 && peak('main') > 0.001)
  const before = await page.evaluate(() => tracks[0].currentTime)
  await page.click('#highlights')
  await audible()
  await page.waitForFunction((time) => tracks[0].currentTime > time && peak('fx') > 0.001, before)
  await page.click('#replayPause')
  await silent()
  await page.click('#replayPause')
  await audible()
  await page.click('#sound')
  await silent()
  await page.click('#sound')
  await audible()
  await page.click('#exitReplay')
  await page.click('#replay')
  await audible()
  await page.click('#music')
  await effectsOnly()
  await page.reload()
  await page.click('#drop:enabled')
  await page.waitForFunction(() => peak('fx') > 0.001)
  assert.equal(await page.evaluate(() => tracks.length), 0)
  assert.deepEqual(errors, [])
  console.log(
    'Triksparken audio passed live, results, highlights, replay, pause, mute and saved music setting',
  )
} finally {
  await browser?.close()
  app.close()
}
