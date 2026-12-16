// npm run build && node tools/check-modes.mjs
// With GAME_URL set, exercise just the public entry flow. No attempts or scores.
import { chromium, webkit } from 'playwright'
import { createApp } from '../server.mjs'
import { once } from 'node:events'
import assert from 'node:assert/strict'

let base = process.env.GAME_URL
let app
if (!base) {
  app = createApp({ dbPath: ':memory:' })
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
  base = 'http://127.0.0.1:' + app.address().port + '/'
}
const browser = process.env.WEBKIT ? await webkit.launch() : await chromium.launch({ channel: 'chrome' })
try {
  for (const [mode, label] of ['Fjellside', 'Hoppbakke', 'Frikjøring'].entries()) {
    const mobile = mode === 2
    const p = await browser.newPage({
      viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 740 },
      isMobile: mobile,
      hasTouch: mobile,
      reducedMotion: mode === 0 ? 'reduce' : 'no-preference',
    })
    p.setDefaultTimeout(15000)
    const errors = [],
      assets = new Set()
    p.on('request', (r) => {
      if (r.url().includes('/modus/')) assets.add(r.url())
    })
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('response', (r) => {
      if (r.url().includes('/modus/')) {
        if (!r.ok() && r.status() !== 304) errors.push([r.status(), r.url()])
      }
    })
    if (mobile)
      await p.addInitScript(() => {
        localStorage.light = 'night'
      })
    await p.goto(base)
    await p.waitForSelector('#loading', { state: 'hidden' })
    assert.equal(assets.size, 0)
    if (mobile) await p.tap('#welcome')
    else await p.keyboard.press('Enter')
    const cards = p.locator('#modePicker button')
    await cards.first().waitFor()
    assert.equal(await cards.count(), 3)
    if (mode === 0) {
      // Audio can be streaming. Check each actual poster instead of waiting for network idle.
      await p.locator('#modePicker video').evaluateAll((clips) =>
        Promise.all(
          clips.map((video) => {
            if (video.hasAttribute('src')) throw Error('Unexpected video request with reduced motion')
            const image = new Image()
            image.src = video.poster
            return image.decode()
          }),
        ),
      )
      assert.equal(assets.size, 3)
      assert.ok([...assets].every((url) => url.endsWith('.webp')))
    } else {
      await p.waitForFunction(() =>
        [...document.querySelectorAll('#modePicker video')].every(
          (v) => v.muted && v.loop && v.currentTime > 0.1 && v.videoWidth > 0,
        ),
      )
    }
    if (mobile) {
      for (const [width, height] of [
        [320, 568],
        [568, 320],
        [844, 390],
        [390, 844],
      ]) {
        await p.setViewportSize({ width, height })
        assert.ok(
          await cards.evaluateAll((items) =>
            items.every((b) => {
              const r = b.getBoundingClientRect()
              return (
                r.x >= 0 &&
                r.right <= innerWidth &&
                r.y >= 0 &&
                r.bottom <= innerHeight &&
                b.scrollWidth <= b.clientWidth
              )
            }),
          ),
          'Cropping at ' + width,
        )
      }
      await cards.nth(mode).tap()
    } else {
      if (mode) await p.keyboard.press('ArrowRight')
      await p.keyboard.press(mode ? 'Enter' : 'Space')
    }
    await p.waitForSelector('#drop')
    assert.equal(await p.locator('#sports [aria-current]').innerText(), label)
    assert.equal(await p.getAttribute('body', 'data-mode'), 'ready')
    assert.equal(await p.getAttribute('[data-sky=' + (mobile ? 'natt' : 'sol') + ']', 'aria-pressed'), 'true')
    assert.ok((await p.isHidden('#welcome')) && (await p.isHidden('#modePicker')))
    if (mode === 0) {
      await p.emulateMedia({ reducedMotion: 'no-preference' })
      await p.reload()
      await p.click('#welcome')
      await p.waitForFunction(() => document.querySelector('#modePicker video').currentTime > 0)
      await p.click('[data-preview=fjellside]')
      await p.waitForFunction(() => !document.querySelector('#modePicker video[src]'))
      await p.waitForSelector('#drop')
      await p.click('#sports a[href="/?hopp"]')
      await p.waitForURL('**/?hopp')
      await p.waitForSelector('#drop')
      await p.click('#sports a[href="/"]')
      await p.waitForURL(base)
      await p.waitForSelector('#drop')
    }
    assert.deepEqual(errors, [])
    console.log(label, 'passed', assets.size, 'preview assets')
    await p.close()
  }
} finally {
  await browser.close()
  app?.close()
}
