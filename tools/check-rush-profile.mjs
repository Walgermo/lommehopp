// Muted, isolated browser sessions and a disposable local database only.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { chromium } from 'playwright'
import { createApp } from '../server.mjs'
import { testInbox } from './test-inbox.mjs'
import { attachRush } from '../rooms.mjs'

const inbox = testInbox()
const app = createApp({ auth: inbox.auth, dbPath: ':memory:', dist: process.env.GAME_DIST })
const stop = attachRush(app)
app.listen(0, '127.0.0.1')
await once(app, 'listening')
const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] })
const errors = []
try {
  async function player(name, width, height) {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: width < 600 })
    page.setDefaultTimeout(12000)
    page.on('pageerror', (e) => errors.push(e.message))
    await page.addInitScript(() => localStorage.setItem('sound', 'off'))
    await page.goto('http://127.0.0.1:' + app.address().port + '/fjordrush.html')
    await page.fill('#nick', name)
    if (width >= 600) {
      await page.click('#private')
      await page.waitForSelector('#rushRegister')
      await page.click('#split')
      await page.waitForSelector('#rushRegister')
    }
    await page.click('#public')
    await page.waitForSelector('#rushRegister')
    assert.equal(await page.evaluate(() => localStorage.getItem('lh-profile-v1')), null)
    await page.click('#rushRegister')
    await inbox.confirm(page, name + '@example.com')
    await page.waitForSelector('#ready')
    return page
  }
  const a = await player('Siri', 1280, 800)
  const b = await player('Ola', 390, 844)
  assert.equal(a.url(), b.url())
  await a.waitForSelector('#roster div:nth-child(2)')
  await Promise.all([a, b].map((p) => p.click('#ready')))
  await Promise.all([a, b].map((p) => p.waitForSelector('body[data-view=race] #hud')))
  await a.goto('http://127.0.0.1:' + app.address().port + '/fjordrush.html')
  await a.click('#split')
  await a.waitForSelector('#rightName')
  await a.click('#switchProfile')
  const key = (page) => page.evaluate(() => localStorage.getItem('lh-player-v1'))
  const original = await key(a)
  await a.fill('#rightName', original)
  await a.click('#splitStart')
  await a.waitForFunction(() => document.querySelector('#splitMessage').textContent.includes('annen profil'))
  assert.equal(await a.inputValue('#rightName'), '')
  await a.fill('#rightName', await key(b))
  await a.click('#splitStart')
  await a.waitForFunction(() => document.querySelector('#rightName').readOnly)
  assert.equal(await a.inputValue('#rightName'), 'Ola')
  await a.click('#splitStart')
  await a.waitForSelector('#splitHud')
  assert.equal(await key(a), original)
  await a.goto('http://127.0.0.1:' + app.address().port + '/fjordrush.html')
  await a.click('#split')
  await a.fill('#rightName', 'Kim')
  await a.click('#splitStart')
  await a.click('#emailCancel')
  assert.equal(await a.isVisible('#copySecond'), false)
  await a.click('#splitStart')
  await inbox.confirm(a, 'kim@example.com')
  await a.waitForSelector('#copySecond')
  assert.equal(await a.evaluate(() => JSON.parse(localStorage['lh-profile-v1']).name), 'Siri')
  assert.deepEqual(errors, [])
  console.log('Desktop and touch profiles registered, same WebSocket room and race.')
} finally {
  await browser.close()
  stop()
  app.close()
}
