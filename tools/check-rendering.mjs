// npm run build && node tools/check-rendering.mjs
// Real browser pixels, both renderer backends, no external score or room services.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { PNG } from 'pngjs'
import { createApp } from '../server.mjs'
import { tiers } from '../src/graphics.js'
import { attachRush } from '../rooms.mjs'

const out = process.env.RENDER_OUT || 'artifacts/rendering'
await mkdir(out, { recursive: true })
const app = createApp({ dbPath: ':memory:', dist: process.env.GAME_DIST || 'dist' })
attachRush(app, { rushKey: app.rushKey, vault: app.rushVault })
app.listen(0, '127.0.0.1')
await once(app, 'listening')
const base = 'http://127.0.0.1:' + app.address().port
const checks = []
const errors = new Set()

function pixels({ data, width }, x, y, w, h, measure) {
  let sum = 0
  for (let j = y; j < y + h; j++) {
    for (let i = x; i < x + w; i++) {
      const offset = 4 * (j * width + i)
      sum += measure(data[offset], data[offset + 1], data[offset + 2])
    }
  }
  return sum
}

async function capture(page, backend, name) {
  const state = await page.evaluate(() => ({ backend: __GAME__.perf.backend, ...__GAME__.state }))
  assert.equal(state.backend, backend)
  const file = backend + '-' + name + '.png'
  const image = PNG.sync.read(await page.screenshot({ path: join(out, file) }))
  const row = { file, state }
  if (['rush', 'hill', 'split'].includes(name)) {
    // Two sky samples, one in each half of the countdown view.
    row.blue = [550, 680].map((x) => Math.round(pixels(image, x, 50, 80, 55, (r, g, b) => b) / 4400))
    if (row.blue.some((v) => v < 100)) errors.add(file + ' missing daylight sky')
  }
  if (name.startsWith('freeride-')) {
    // The default red suit used to drop below the HUD at the first crest.
    assert.equal(state.follow, 'wide')
    const rider = pixels(image, 550, 310, 180, 255, (r, g, b) => Number(r > g + 35 && r > b + 20))
    row.rider = rider
    if (rider < 100) errors.add(file + ' missing skier in chase view')
  }
  if (name === 'park-lip') {
    row.stripe = pixels(image, 380, 465, 150, 58, (r, g, b) => r - b > 65)
    row.arrows = pixels(image, 0, 469, 288, 23, (r, g, b) => b - r > 55)
    if (row.stripe < 700 || row.arrows < 500) errors.add(file + ' missing takeoff markings')
  }
  console.log(file, state.tick, row.blue ?? '', row.stripe ?? '', row.arrows ?? '')
  checks.push(row)
}

async function check(browser, backend, id, path, tier, scenes = []) {
  const mobile = id === 'phone'
  const page = await browser.newPage({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 720 },
    hasTouch: mobile,
    isMobile: mobile,
    locale: 'nb-NO',
  })
  const fail = (message) => errors.add(backend + ' ' + id + ' ' + message.slice(0, 600))
  page.on('pageerror', (e) => fail(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error' || /THREE\.(TSL|AttributeNode)|validation error/i.test(m.text())) fail(m.text())
  })
  try {
    await page.addInitScript(() => {
      Object.assign(localStorage, { sound: 'off', music: 'off', nick: 'Test', light: 'sol' })
      let state = 34
      Math.random = () => (state = (Math.imul(1664525, state) + 1013904223) >>> 0) / 4294967296
    })
    await page.goto(base + path + 'debug=1&vaer=sol&grafikk=' + tier + '&renderer=' + backend)
    await page.waitForFunction(() => window.__GAME__?.ready)
    const actualTier = await page.evaluate(() => __GAME__.state.tier)
    assert.equal(typeof actualTier === 'number' ? tiers[actualTier] : actualTier, tier, 'unexpected tier')
    await page.waitForTimeout(600)
    if (id === 'split') {
      await page.click('#split')
      await page.fill('#rightName', 'Kim')
      await page.click('#splitStart')
      await page.waitForFunction(() =>
        document.querySelector('#rightHud strong')?.textContent.includes('Kim'),
      )
      await page.waitForTimeout(550)
      assert.ok(await page.evaluate(() => __GAME__.state.split))
      await capture(page, backend, 'split')
      await page.waitForFunction(() => document.querySelector('#rightHud').textContent.includes('km/t'))
      await page.waitForTimeout(1600)
      await capture(page, backend, 'race')
    } else {
      await capture(page, backend, id)
      if (scenes.length && (await page.isVisible('#welcome'))) {
        await page.click('#welcome')
        if (await page.isVisible('#modePicker')) await page.click('[data-preview=fjellside]')
      }
      for (const scene of scenes) {
        const result = await page.evaluate((name) => {
          __GAME__.setPaused(true)
          return __GAME__.setScene(name)
        }, scene)
        assert.equal(result.state, scene)
        await capture(page, backend, id + '-' + scene)
      }
    }
  } catch (error) {
    fail(error.message)
  } finally {
    await page.close()
  }
}

let browser
try {
  browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] })
  for (const backend of (process.env.RENDERER || 'webgpu,webgl').split(',')) {
    await check(browser, backend, 'rush', '/fjordrush.html?', 'ytelse')
    await check(browser, backend, 'split', '/fjordrush.html?', 'kvalitet')
    await check(browser, backend, 'park', '/triksparken.html?', 'kvalitet', ['approach', 'lip', 'air'])
    await check(browser, backend, 'pond', '/vannsklie.html?', 'kvalitet', [
      'approach', 'entry', 'water', 'buoy', 'carveLeft', 'carveRight', 'skim', 'splash', 'rings', 'shore',
    ])
    await check(browser, backend, 'phone', '/vannsklie.html?', 'kvalitet', ['skim'])
    await check(browser, backend, 'hill', '/?', 'ytelse')
    await check(browser, backend, 'downhill', '/?', 'kvalitet', ['active-play', 'finish'])
    await check(browser, backend, 'freeride', '/?fri=123456&', 'kvalitet', [
      'crest', 'airborne', 'touchdown', 'recovery', 'clear',
    ])
    await check(browser, backend, 'jump', '/?hopp&', 'kvalitet', ['air', 'finish'])
  }
} finally {
  await browser?.close()
  app.close()
}
await writeFile(join(out, 'report.json'), JSON.stringify({ checks, errors: [...errors] }, null, 2))
assert.deepEqual([...errors], [])
