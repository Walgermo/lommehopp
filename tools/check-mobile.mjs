// node tools/check-mobile.mjs — bundled game, local rooms and disposable scores.
// Run with SHOTS=artifacts/mobile to retain screenshots. Frame times describe
// desktop Chrome under touch emulation, not the hardware of a specific phone.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { PNG } from 'pngjs'
import { build } from 'vite'
import { attachRush } from '../rooms.mjs'
import { createApp } from '../server.mjs'
import { testInbox } from './test-inbox.mjs'
const inbox = testInbox()


const devices = [
  { width: 320, height: 568, dpr: 2, top: 44, bottom: 34 },
  { width: 412, height: 915, dpr: 2.625, top: 24, bottom: 16 },
  { width: 440, height: 956, dpr: 3, top: 59, bottom: 34 },
  { width: 768, height: 1024, dpr: 2, top: 24, bottom: 20 },
]

async function exercise(browser, base, { width, height, dpr, top, bottom }) {
  const page = await browser.newPage({
    locale: 'nb-NO',
    viewport: { width, height },
    deviceScaleFactor: dpr,
    isMobile: true,
    hasTouch: true,
  })
  const errors = []
  page.setDefaultTimeout(15000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push([r.status(), r.url()])
  })
  await page.addInitScript((name) => {
    localStorage.sound = 'off'
    localStorage.nick = name
  }, 'Mobil' + width)
  const session = await page.context().newCDPSession(page)
  const tap = (selector) => page.locator(selector).tap()
  const shot = (state) =>
    page.screenshot({
      path: process.env.SHOTS ? join(process.env.SHOTS, width + '-' + state + '.png') : undefined,
      scale: 'css',
    })
  let insets
  async function rotate(landscape) {
    insets = landscape
      ? { top: 0, bottom: Math.min(21, bottom), left: top, right: top }
      : { top, bottom, left: 0, right: 0 }
    await page.setViewportSize(landscape ? { width: height, height: width } : { width, height })
    await session.send('Emulation.setSafeAreaInsetsOverride', { insets })
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    )
  }

  // Check the target against both the physical cutouts and the real hit test.
  async function targets(selector, count) {
    const buttons = await page.locator(selector).evaluateAll(
      (nodes, safe) =>
        nodes.map((b, i) => {
          const { x, y, width, height, right, bottom } = b.getBoundingClientRect()
          const point = { id: i + 1, x: x + width / 2, y: y + height / 2 }
          if (
            width < 43.5 ||
            height < 43.5 ||
            x < safe.left - 0.5 ||
            y < safe.top - 0.5 ||
            right > innerWidth - safe.right + 0.5 ||
            bottom > innerHeight - safe.bottom + 0.5 ||
            !b.contains(document.elementFromPoint(point.x, point.y))
          )
            throw Error(
              'Clipped, small or obstructed: ' + b.outerHTML.slice(0, 75) + ' ' + [x, y, width, height],
            )
          return point
        }),
      insets,
    )
    assert.equal(buttons.length, count, selector)
    return buttons
  }

  async function thumbs(selector, active, count, jump) {
    const points = await targets(selector, count)
    const send = (type, ...touchPoints) => session.send('Input.dispatchTouchEvent', { type, touchPoints })
    await send('touchStart', points[0])
    await send('touchStart', points[0], points[jump])
    await page.locator(active).nth(1).waitFor()
    await send('touchCancel')
    await page.locator(active).first().waitFor({ state: 'hidden' })
    assert.equal(await page.evaluate(() => window.scrollY), 0)
  }

  async function sample(mode, progress) {
    const before = await page.locator(progress).evaluate((el) => el.outerHTML)
    const metrics = await page.evaluate(async () => {
      const canvas = document.querySelector('#view')
      if (
        !canvas.width ||
        !canvas.height ||
        canvas.clientWidth !== innerWidth ||
        canvas.clientHeight !== innerHeight
      )
        throw Error('Canvas did not resize')
      const next = () => new Promise((resolve) => requestAnimationFrame(resolve))
      const start = await next()
      const times = []
      let last = start
      while (last - start < 1200) {
        const now = await next()
        times.push(now - last)
        last = now
      }
      times.sort((a, b) => a - b)
      return {
        fps: +((times.length * 1000) / (last - start)).toFixed(1),
        p95ms: +times[Math.ceil(times.length * 0.95) - 1].toFixed(1),
        canvas: [canvas.width, canvas.height],
      }
    })
    assert.notEqual(await page.locator(progress).evaluate((el) => el.outerHTML), before, mode + ' stopped')
    assert.equal(await page.evaluate(() => localStorage.sound), 'off')
    assert.deepEqual(errors, [])
    // The middle of the viewport shows the slope and skier, clear of the HUD.
    const image = PNG.sync.read(await shot(mode))
    const colors = new Set()
    for (let y = Math.floor(height * 0.42); y < height * 0.6; y += 4)
      for (let x = Math.floor(width * 0.25); x < width * 0.75; x += 4)
        colors.add(image.data.readUInt32BE((y * image.width + x) * 4))
    assert.ok(colors.size > 32, mode + ' blank playfield')
    console.log(width, mode, metrics)
  }

  try {
    await rotate(false)
    await page.goto(base)
    await tap('#welcome')
    await targets('[data-preview]:not([hidden])', 6)
    await tap('[data-preview=fjellside]')
    await tap('#choose')
    await tap('#collection #colors button[aria-label=Granskog]')
    await tap('#collection #keep')
    await shot('skistua')
    await tap('#collection #wear')
    const saved = await page.evaluate(() => JSON.parse(localStorage['lommehopp-wardrobe-v1']))
    assert.equal(saved.outfit.colors.suit, 3)
    assert.deepEqual(saved.slots[0], saved.outfit)

    for (const [mode, path] of [
      ['fjellside', ''],
      ['fri', '?fri=123456'],
      ['hopp', '?hopp'],
    ]) {
      if (path) {
        await rotate(false)
        await page.goto(base + path)
        await tap('#welcome')
      }
      await targets('#drop, #choose, #menuButton', 3)
      await tap('#drop')
      await page.locator('body[data-mode=run]').waitFor({ state: 'attached' })
      if (mode === 'hopp') {
        await targets('#push', 1)
        await tap('#push')
      }
      await sample(mode, '#fraction')
      if (mode !== 'hopp') {
        await thumbs('#turnL, #turnR, #pop', '#turnL.held, #pop[data-state=lift]', 3, 1)
      }
      await tap('#stop')
      await rotate(true)
      await tap('#pauseMenu .back')
      await targets('#drop, #choose, #menuButton', 3)
    }

    await rotate(false)
    await page.goto(base + 'triksparken.html')
    await tap('#drop')
    await page.waitForSelector('#pause')
    await thumbs('[data-bit]', '[data-bit].held', 5, 2)
    await sample('park', '#pin')
    await rotate(true)
    await targets('[data-bit]', 5)
    await tap('#pause')
    await tap('#resume')
    await page.waitForSelector('#pause')

    await rotate(false)
    await page.goto(base + 'fjordrush.html')
    await page.waitForSelector('#private:enabled')
    await targets('#mute, #home', 2)
    await tap('#private')
    if (await page.isVisible('#rushRegister')) {
      await tap('#rushRegister')
      await inbox.confirm(page, 'mobil' + width + '@example.com')
    }
    await page.waitForSelector('#practice')
    await targets('#mute, #menu, #home', 3)
    await tap('#practice')
    await page.waitForSelector('#endPractice')
    await page.waitForSelector('#count[data-go=true]')
    await thumbs('[data-key]', '[data-key].active', 5, 3)
    await sample('rush', '#left')
    for (const landscape of [false, true]) {
      await rotate(landscape)
      await tap('#showMap')
      await targets('#showMap, #menu, #mute, #endPractice, [data-key]', 9)
      const clear = await page.evaluate(() => {
        const map = document.querySelector('.rushAtlas').getBoundingClientRect()
        const side = matchMedia('(orientation: landscape) and (min-width: 540px)').matches
        return (
          map.height > 0 &&
          map.bottom <= document.querySelector('#pace').getBoundingClientRect().top &&
          (!side || map.left > innerWidth / 2)
        )
      })
      assert.ok(clear, 'Map overlaps speed or skier')
      await shot(landscape ? 'map-wide' : 'map')
      await tap('#showMap')
    }
    await tap('#endPractice')
    await page.waitForSelector('#practice')
    assert.deepEqual(errors, [])
  } catch (err) {
    console.error(width, page.url(), errors)
    await shot('failure')
    throw err
  } finally {
    await page.close()
  }
}

const dist = await mkdtemp(join(tmpdir(), 'lommehopp-mobile-'))
let app, browser
try {
  await build({
    envDir: false,
    logLevel: 'error',
    build: { outDir: dist },
    define: { 'import.meta.env.VITE_RUSH_URL': '"/ws/rush"' },
  })
  app = createApp({ auth: inbox.auth, dbPath: ':memory:', dist, rush: null })
  attachRush(app)
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
  browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--mute-audio'] })
  for (const device of devices)
    await exercise(browser, 'http://127.0.0.1:' + app.address().port + '/', device)
} finally {
  await browser?.close()
  app?.close()
  await rm(dist, { recursive: true, force: true })
}
