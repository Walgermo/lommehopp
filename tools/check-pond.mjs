// Run against the build and a disposable score vault. No production writes.
import { chromium } from 'playwright'
import { once } from 'node:events'
import { strict as assert } from 'node:assert'
import { createApp } from '../server.mjs'

const app = createApp({ dbPath: ':memory:', dist: process.env.GAME_DIST })
app.listen(0, '127.0.0.1')
await once(app, 'listening')
const base = 'http://127.0.0.1:' + app.address().port
const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] })
const errors = []
try {
  for (const phone of [false, true]) {
    const width = phone ? 390 : 1280
    const p = await browser.newPage({
      locale: phone ? 'en-US' : 'nb-NO',
      viewport: { width, height: phone ? 844 : 720 },
      hasTouch: phone,
      isMobile: phone,
    })
    p.setDefaultTimeout(20000)
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text())
    })
    await p.route('**/*', (route) =>
      route
        .request()
        .url()
        .startsWith(base + '/')
        ? route.continue()
        : route.abort(),
    )
    await p.addInitScript(() => {
      localStorage.sound = 'off'
      localStorage.music = 'off'
    })
    const shoot = async (label) => {
      if (process.env.POND_SHOTS)
        await p.screenshot({ path: process.env.POND_SHOTS + '/' + label + width + '.jpg', quality: 93 })
    }
    await p.goto(base + '/#modus')
    await p.click('[data-preview=vannsklie]')
    await p.waitForSelector('#drop:enabled')
    assert.equal(await p.textContent('h1'), phone ? 'Pond Skimming' : 'Vannsklie')
    await shoot('start')
    await p.click('#help')
    await p.click('.closeGuide')
    await p.click('#drop')
    await p.fill('#nick', phone ? 'Siri' : 'Ola')
    await p.click('#confirm')
    await p.waitForSelector('[data-phase=play]')
    if (phone) {
      await p.waitForFunction(() => document.querySelector('#upLabel').textContent === 'Speed')
      await p.tap('#pause')
      await p.tap('#resume')
    } else {
      await p.keyboard.press('Escape')
      await p.waitForSelector('#pauseMenu[open]')
      await p.keyboard.press('f')
      await p.waitForSelector('#photo[open]')
      await p.keyboard.press('ArrowRight')
      await p.click('#photoIn')
      const download = p.waitForEvent('download')
      await p.click('#photoSave')
      assert.match((await download).suggestedFilename(), /\.png$/)
      await p.keyboard.press('Escape')
      await p.waitForSelector('#photo', { state: 'hidden' })
      await p.keyboard.press('Escape')
    }
    await p.waitForSelector('[data-phase=play]')
    const saved = p.waitForResponse('**/api/scores?sport=pond')
    if (!phone) await p.keyboard.down('ArrowUp')
    await p.waitForSelector('#rail:visible')
    await p.waitForTimeout(900)
    if (!phone) await p.keyboard.up('ArrowUp')
    if (phone) assert.equal(await p.textContent('#upLabel'), 'Lower')
    await shoot('skim')
    await p.waitForFunction(
      () => parseFloat(document.querySelector('#meters').textContent.replace(',', '.')) >= 3.5,
    )
    if (phone) {
      const box = await p.locator('[data-bit="2"]').boundingBox()
      const cdp = await p.context().newCDPSession(p)
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: box.x + 20, y: box.y + 20 }],
      })
      await p.waitForTimeout(300)
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    } else {
      await p.keyboard.down('ArrowDown')
      await p.waitForTimeout(300)
      await p.keyboard.up('ArrowDown')
    }
    const res = await saved
    const score = await res.json()
    console.log(width, score.ms, score.details?.success, score.rank, score.error)
    assert.equal(res.status(), 200)
    assert.ok(score.details.success)
    assert.equal(score.details.distance, 120)
    await p.waitForTimeout(850)
    await shoot('finish')
    const total = await p.innerText('#total')
    assert.equal(Number(total.replace(/\D/g, '')), score.ms)
    await p.click('#ranking')
    for (const period of ['week', 'all', 'day']) {
      await p.click('[data-period=' + period + ']')
      await p.waitForSelector('#scores .me')
    }
    await p.click('#board .close')
    await p.click('#replay')
    await p.waitForSelector('[data-phase=replay]')
    if (phone) await p.tap('#exitReplay')
    else await p.waitForSelector('[data-phase=result]')
    assert.equal(await p.innerText('#total'), total)
    const fail = p.waitForResponse('**/api/scores?sport=pond')
    await p.click('#again')
    await p.waitForSelector('#rail:visible')
    await p.keyboard.down('ArrowRight')
    const splash = await (await fail).json()
    await p.keyboard.up('ArrowRight')
    assert.equal(splash.details?.success, false)
    assert.ok(splash.ms > 0 && splash.ms < score.ms)
    await p.waitForTimeout(740)
    await shoot('fall')
    await p.click('#results .close')
    await p.waitForSelector('[data-phase=ready]')
    assert.match((await p.innerText('#best')).replace(/\D/g, ''), new RegExp(String(score.ms)))
    await p.close()
  }
  assert.deepEqual(errors, [])
  console.log('Pond Skimming passed, keyboard and touch, replay, high score and splash')
} finally {
  await browser.close()
  app.close()
}
