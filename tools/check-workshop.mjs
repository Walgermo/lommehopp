// Check the actual gain envelopes without playing meeting-room audio.
import { chromium } from 'playwright'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { createApp } from '../server.mjs'

const app = createApp({ dbPath: ':memory:', dist: process.env.GAME_DIST })
app.listen(0, '127.0.0.1')
await once(app, 'listening')
const base = process.env.GAME_URL || 'http://127.0.0.1:' + app.address().port + '/'
const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] })
try {
  for (const mobile of [false, true]) {
    const p = await browser.newPage({
      viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 760 },
      isMobile: mobile,
      hasTouch: mobile,
      reducedMotion: mobile ? 'reduce' : 'no-preference',
    })
    const errors = []
    p.on('pageerror', (e) => {
      errors.push(e.message)
      console.error(e.message)
    })
    p.setDefaultTimeout(12000)
    await p.addInitScript((mute) => {
      localStorage.sound = mute ? 'off' : 'on'
      const wind = new Map()
      window.wind = () => [...wind.values()]
      window.notes = []
      const target = AudioParam.prototype.setTargetAtTime
      AudioParam.prototype.setTargetAtTime = function (value, time, tau) {
        if (wind.has(this) || tau === 0.32 || tau === 0.29) wind.set(this, value)
        return target.apply(this, arguments)
      }
      const start = AudioBufferSourceNode.prototype.start
      AudioBufferSourceNode.prototype.start = function () {
        if (!this.loop) window.notes.push(Math.round(this.buffer.duration * 1000))
        return start.apply(this, arguments)
      }
    }, mobile)
    await p.goto(base + '?fri=893617#inspect')
    await p.click('#welcome')
    await p.waitForSelector('#choose')
    if (!mobile) await p.waitForFunction(() => wind().filter((v) => v > 0).length >= 2)
    await p.evaluate(() => {
      window.notes = []
    })
    await p.click('#choose')
    const hasZoom = (z) => p.waitForFunction((z) => window.__THREE_GAME_DIAGNOSTICS__?.zoom === z, z)
    await hasZoom(1)
    const audio = await p.evaluate(() => [wind(), notes])
    assert.ok(
      audio[0].every((v) => v === 0),
      JSON.stringify(audio),
    )
    if (mobile) assert.deepEqual(audio[1], [])
    else assert.deepEqual(audio[1].slice(-2), [235, 171])
    const shot = async (name) => {
      if (process.env.SHOTS)
        await p.screenshot({ path: process.env.SHOTS + '/' + name + '-' + p.viewportSize().width + '.jpg' })
    }
    await shot('bench')
    const toy = p.locator('#collection #toy')
    if (mobile) {
      const cdp = await p.context().newCDPSession(p)
      const { x, y, width, height } = await toy.boundingBox()
      const gesture = (type, d) =>
        cdp.send('Input.dispatchTouchEvent', {
          type,
          touchPoints: d ? [-1, 1].map((s, id) => ({ x: x + width / 2 + s * d, y: y + height / 2, id })) : [],
        })
      await gesture('touchStart', 28)
      await gesture('touchMove', 80)
      await gesture('touchEnd', 0)
    } else {
      await toy.hover({ position: { x: 360, y: 380 } })
      await p.mouse.wheel(0, -600)
    }
    await hasZoom(2.1)
    await shot('detail')
    await p.click('#collection #motor')
    await p.click('#collection #zoom')
    await hasZoom(1)
    await p.click('#collection #zoom')
    await hasZoom(2.1)
    if (!mobile) {
      await toy.press('0')
      await hasZoom(1)
      await toy.press('=')
      await hasZoom(1.25)
    }
    await p.click('#collection #backToGame')
    if (!mobile) await p.waitForFunction(() => wind().some((v) => v > 0))
    await p.click('#choose')
    await hasZoom(1)
    assert.deepEqual(errors, [])
    await p.close()
  }
  console.log('Skistua passed desktop and touch zoom, wind fade, entry sounds, mute and reopen')
} finally {
  await browser.close()
  app.close()
}
