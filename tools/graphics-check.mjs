// Run with npm start active. This exercises the production menu, including changes during a pause.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { skies, tiers } from '../src/graphics.js'
const browser = await chromium.launch({ channel: 'chrome' })
try {
  for (const mobile of [false, true]) {
    const p = await browser.newPage({
      viewport: mobile ? { width: 390, height: 820 } : { width: 1280, height: 720 },
      hasTouch: mobile,
      isMobile: mobile,
    })
    await p.addInitScript(() => {
      localStorage.nick = 'Grafikktest'
    })
    await p.route('**/api/scores*', (route) =>
      route.request().method() === 'POST' ? route.fulfill({ json: { rank: 1 } }) : route.continue(),
    )
    const errors = []
    p.on('pageerror', (e) => errors.push(e.stack))
    p.on('console', (e) => {
      if (e.type() === 'error') errors.push(e.text())
    })
    const base = process.env.GAME_URL || 'http://127.0.0.1:4173/'
    await p.goto(base + (mobile ? '?hopp' : ''))
    await p.waitForSelector('#loading', { state: 'hidden' })
    await p.click('#welcome')
    if (await p.isVisible('#modePicker')) await p.click('[data-preview=fjellside]')
    const click = (selector) => p.locator(selector).click()
    const frames = () =>
      p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))))
    const brand = await p.locator('.brand').boundingBox()
    const menu = await p.locator('#menuButton').boundingBox()
    assert.ok(brand.x + brand.width <= menu.x)
    assert.ok(await p.isHidden('#sports'))
    await click('#menuButton')
    await click('#visual')
    for (const q of tiers) {
      await click('[data-tier=' + q + ']')
      for (const w of Object.keys(skies)) {
        const selector = '[data-sky=' + w + ']'
        await click(selector)
        await frames()
        assert.equal(await p.getAttribute(selector, 'aria-pressed'), 'true')
        assert.equal(await p.getAttribute('[data-tier=' + q + ']', 'aria-pressed'), 'true')
        assert.equal(await p.getAttribute('#skySwitch', 'aria-pressed'), String(w === 'natt'))
      }
    }
    await click('#graphics .dismiss')
    await click('#gameMenu .x')
    await click('#drop')
    await p.waitForTimeout(1500)
    await click('#stop')
    await click('#pauseOptions')
    await click('#guide')
    await p.keyboard.press('Escape')
    await p.waitForSelector('#info', { state: 'hidden' })
    assert.ok(await p.isVisible('#gameMenu'))
    await click('#gameMenu .x')
    assert.ok(await p.isVisible('#pauseMenu'))
    assert.deepEqual(
      await p
        .locator('#pauseMenu > button')
        .allTextContents()
        .then((labels) => labels.map((text) => text.trim())),
      ['Fortsett', 'Start på nytt', 'Fotomodus'],
    )
    assert.ok(await p.isHidden('#hud'))
    assert.ok(await p.isHidden('#music'))
    if (mobile) await p.tap('#photoMode')
    else await p.keyboard.press('f')
    await p.waitForSelector('#photo[open]')
    assert.ok(await p.isHidden('#pauseMenu'))
    await p.keyboard.press('ArrowLeft')
    await click('#photoIn')
    const download = p.waitForEvent('download')
    await click('#photoSave')
    const photo = await download
    assert.match(photo.suggestedFilename(), /^Lommehopp-\d+\.png$/)
    assert.equal(await photo.failure(), null)
    if (mobile) await p.tap('#photo .dismiss')
    else await p.keyboard.press('Escape')
    await p.waitForSelector('#pauseMenu', { state: 'visible' })
    await click('#pauseVisual')
    assert.ok(await p.isVisible('#music'))
    await p.keyboard.press('Escape')
    await p.waitForSelector('#graphics', { state: 'hidden' })
    assert.ok(await p.isVisible('#pauseMenu'))
    await click('#pauseVisual')
    await click('[data-tier=ytelse]')
    await click('[data-sky=sno]')
    await click('#graphics .dismiss')
    assert.equal(await p.isVisible('#pauseMenu'), true)
    await click('#pauseMenu .dismiss')
    await p.waitForTimeout(1100)
    await click('#retry')
    await p.goto(base + (mobile ? '' : '?hopp'))
    await p.waitForSelector('#loading', { state: 'hidden' })
    await p.click('#welcome')
    if (await p.isVisible('#modePicker')) await p.click('[data-preview=fjellside]')
    await click('#menuButton')
    await click('#visual')
    assert.equal(await p.getAttribute('[data-sky=sno]', 'aria-pressed'), 'true')
    assert.equal(await p.getAttribute('[data-tier=ytelse]', 'aria-pressed'), 'true')
    // The fjord and its reflection use separate materials on the alpine route.
    await p.goto(base + '?fri=557856')
    await p.waitForSelector('#loading', { state: 'hidden' })
    await click('#welcome')
    await click('#menuButton')
    await click('#visual')
    for (const w of Object.keys(skies)) {
      await click('[data-sky=' + w + ']')
      await frames()
    }
    assert.deepEqual([...new Set(errors)], [])
    console.log(
      mobile ? 'Touch' : 'Desktop',
      '18 settings, pause, preference retention and fjord lighting passed',
    )
    await p.close()
  }
} finally {
  await browser.close()
}
