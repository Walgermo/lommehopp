import { chromium } from 'playwright'
import { createApp } from '../server.mjs'
import { once } from 'node:events'
import assert from 'node:assert/strict'
const app = createApp({ dbPath: ':memory:', dist: process.env.GAME_DIST })
app.listen(0, '127.0.0.1')
await once(app, 'listening')
const base = 'http://127.0.0.1:' + app.address().port
const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] })
try {
  for (const mobile of [false, true]) {
    const p = await browser.newPage({
      viewport: mobile ? { width: 375, height: 812 } : { width: 1180, height: 740 },
      isMobile: mobile,
      hasTouch: mobile,
    })
    p.setDefaultTimeout(7000)
    const errors = [],
      req = []
    p.on('request', (r) => {
      if (r.url().includes('/music/')) req.push(r.url().split('/').at(-1))
    })
    p.on('pageerror', (e) => {
      console.log(e)
      errors.push(e.message)
    })
    await p.addInitScript(() => {
      localStorage.nick = 'Prøvehopp'
      window.tracks = []
      window.wind = []
      const set = AudioParam.prototype.setTargetAtTime
      AudioParam.prototype.setTargetAtTime = function (level, time, tau) {
        if (tau === 0.32) window.wind.push(level)
        return set.apply(this, arguments)
      }
      const connect = AudioContext.prototype.createMediaElementSource
      AudioContext.prototype.createMediaElementSource = function (t) {
        window.tracks.push(t)
        const source = connect.call(this, t)
        const attach = source.connect.bind(source)
        source.connect = (fader) => {
          t.levels = []
          const target = fader.gain.setTargetAtTime.bind(fader.gain)
          fader.gain.setTargetAtTime = (level, ...args) => {
            t.levels.push(level)
            return target(level, ...args)
          }
          return attach(fader)
        }
        return source
      }
    })
    const hit = (s) => (mobile ? p.tap(s) : p.click(s))
    async function check(song) {
      await p.waitForFunction(
        (song) => {
          const live = window.tracks.filter((t) => !t.paused)
          return (
            live.length === 1 &&
            live[0].loop &&
            live[0].currentTime > 0 &&
            live[0].readyState >= 2 &&
            live[0].src.endsWith('/' + song + '.mp3')
          )
        },
        song,
        { polling: 80 },
      )
    }
    await p.goto(base)
    await hit('#welcome')
    await check('fjorden-at-dusk')
    await p.waitForFunction(() => window.wind.length && window.tracks[0].levels.at(-1) > 0.12)
    const mix = () => p.evaluate(() => [window.tracks[0].levels.at(-1), window.wind.at(-1)])
    const [menu, soft] = await mix()
    assert.ok(soft > 0 && soft < 0.07)
    await hit('[data-preview=fjellside]')
    await p.waitForFunction(() => window.wind.at(-1) > 0.09 && window.tracks[0].levels.at(-1) === 0.12)
    assert.ok((await mix())[0] < menu)
    await hit('#menuButton')
    await p.waitForFunction(() => window.wind.at(-1) < 0.07 && window.tracks[0].levels.at(-1) > 0.12)
    assert.equal(await p.evaluate(() => window.tracks.length), 1)
    req.length = 0
    await p.goto(base + '/?fri=123456')
    await p.waitForSelector('#welcome')
    assert.deepEqual(req, [])
    await hit('#welcome')
    await check('fjorden-at-dusk')
    await hit('#menuButton')
    await hit('#visual')
    assert.equal(await p.inputValue('#rideMusic'), 'auto')
    assert.equal(await p.inputValue('#rideVolume'), '70')
    await p.fill('#rideVolume', '0')
    assert.equal(await p.innerText('#ridePercent'), '0 %')
    await check('fjorden-at-dusk')
    await p.fill('#rideVolume', '100')
    const opts = await p.locator('#rideMusic option').evaluateAll((opts) => opts.map((o) => o.value))
    assert.deepEqual(opts, [
      'auto',
      'fjord-breakbeat',
      'half-down-the-slope',
      'half-down-the-slope-2',
      'fjord-ascent',
    ])
    await p.selectOption('#rideMusic', opts.at(-1))
    console.log(
      mobile,
      opts,
      await p
        .locator('#graphics')
        .evaluate((d) => [d.offsetHeight, d.scrollHeight, d.offsetWidth, d.scrollWidth]),
    )
    await p.selectOption('#rideMusic', 'auto')
    await hit('#graphics .dismiss')
    await hit('#gameMenu .x')
    assert.ok(req.every((n) => n === 'fjorden-at-dusk.mp3'))
    const hist = []
    for (let i = 0; i < opts.length; i++) {
      await hit('#drop')
      await p.locator('body[data-mode=run]').waitFor({ state: 'attached' })
      const name = await p.evaluate(() => localStorage['ride-history'].split(',').at(-1))
      hist.push(name)
      await check(name)
      console.log('played', name)
      if (i === 0) {
        await p.keyboard.down('ArrowRight')
        await p.waitForTimeout(350)
        await p.keyboard.up('ArrowRight')
        await p.keyboard.press('Space')
        await p.waitForTimeout(450)
        const levels = await p.evaluate(() => window.tracks.find((t) => !t.paused).levels)
        assert.ok(levels[0] > 0 && new Set(levels).size === 1, 'Steering and jumping changed music gain')
        await hit('#stop')
        await p.waitForFunction(() => window.tracks.every((t) => t.paused))
        await hit('#pauseMenu .dismiss')
        await check(name)
      }
      if (i < opts.length - 1) await hit('#retry')
    }
    assert.deepEqual(new Set(hist.slice(0, -1)), new Set(opts.slice(1)))
    assert.equal(hist[0], hist.at(-1))
    const fixed = opts.slice(1).find((o) => o !== hist.at(-1))
    await hit('#stop')
    await hit('#pauseVisual')
    assert.equal(await p.inputValue('#rideVolume'), '100')
    await p.fill('#rideVolume', '82')
    await p.selectOption('#rideMusic', fixed)
    await hit('#graphics .dismiss')
    await hit('#pauseMenu .dismiss')
    await check(fixed)
    await hit('#retry')
    await check('fjorden-at-dusk')
    await p.reload()
    await hit('#welcome')
    await hit('#menuButton')
    await hit('#visual')
    assert.equal(await p.inputValue('#rideMusic'), fixed)
    assert.equal(await p.inputValue('#rideVolume'), '82')
    await hit('#graphics .dismiss')
    await hit('#gameMenu .x')
    await hit('#drop')
    await p.locator('body[data-mode=run]').waitFor({ state: 'attached' })
    await check(fixed)
    await p.goto(base + '/?hopp')
    await hit('#welcome')
    await hit('#menuButton')
    await hit('#visual')
    assert.equal(await p.isHidden('#rideMusic'), true)
    assert.equal(await p.isHidden('#rideVolume'), true)
    assert.deepEqual(errors, [])
    console.log('passed', mobile ? 'mobile' : 'desktop', hist, fixed)
    await p.close()
  }
} finally {
  await browser.close()
  app.close()
}
