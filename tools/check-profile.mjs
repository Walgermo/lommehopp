// Local-only scores and accounts. Never send a browser test to a public board.
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { attachRush } from '../rooms.mjs'
import { createApp } from '../server.mjs'
import { testInbox } from './test-inbox.mjs'
const inbox = testInbox()

const app = createApp({ trustProxy: true, auth: inbox.auth, dbPath: ':memory:', dist: process.env.GAME_DIST })
const stop = attachRush(app, { path: process.env.TEST_RUSH_PATH })
app.listen(0, '127.0.0.1')
await once(app, 'listening')
const url = 'http://127.0.0.1:' + app.address().port
const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] })
try {
  const errors = []
  async function open(width, height) {
    const p = await browser.newPage({
      locale: 'nb-NO',
      viewport: { width, height },
      reducedMotion: 'reduce',
      hasTouch: true,
    })
    p.setDefaultTimeout(12000)
    p.on('pageerror', (err) => errors.push(err.message))
    await p.addInitScript(() => {
      localStorage.sound = 'off'
    })
    const calls = []
    p.on('request', (r) => {
      if (r.url().endsWith('/api/profile')) calls.push(r.postDataJSON().action)
    })
    await p.goto(url)
    await p.tap('#welcome')
    assert.ok(await p.locator('#pickerProfile span').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await p.tap('[data-preview=fjellside]')
    await p.tap('#menuButton')
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/menu-' + width + '.jpg' })
    assert.equal(await p.innerText('#profileLabel'), 'Logg inn')
    await p.tap('#openProfile')
    assert.equal(calls.length, 0)
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/guest-' + width + '.jpg' })
    return p
  }
  const p = await open(390, 844)
  await p.tap('#newProfile')
  await p.fill('#profileName', 'Vinter')
  await p.tap('#registerProfile')
  await p.waitForSelector('#playerEmail')
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/email.jpg' })
  await p.tap('#emailCancel')
  assert.equal(await p.evaluate(() => localStorage.getItem('lh-profile-v1')), null)
  await p.tap('#registerProfile')
  await inbox.confirm(p, 'vinter@example.com')
  assert.equal(await p.evaluate(() => JSON.stringify(localStorage).includes('vinter@example.com')), false)
  await p.waitForSelector('#backupProfile')
  assert.equal(await p.textContent('#profileLabel'), 'Vinter')
  assert.equal(await p.isVisible('#deleteProfile'), false)
  assert.equal(await p.locator('#profileRecords div').count(), 0)
  assert.equal(await p.textContent('#colorCount'), '0 av 3 låst opp')
  const code = await p.evaluate(() => localStorage['lh-player-v1'])
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/registered.jpg' })
  await p.tap('#profileDialog .x')
  await p.tap('#openProfile')
  assert.equal(await p.isVisible('#backupProfile'), false)
  assert.equal(await p.isVisible('#deleteProfile'), false)
  await p.tap('#profileDialog .x')
  await p.tap('#gameMenu .x')
  await p.tap('#choose')
  await p.tap('#collection #colors button[aria-label=Granskog]')
  await p.tap('#collection #keep')
  const write = p.waitForResponse(
    (r) => r.url().endsWith('/api/profile') && r.request().postDataJSON().action === 'save',
  )
  await p.tap('#collection #wear')
  assert.equal((await write).status(), 200)
  await p.waitForFunction(() => localStorage['lh-outfit-dirty'] === '')
  const other = await open(1280, 760)
  await other.tap('#byCode')
  await other.fill('#profileCode', code)
  await other.tap('#emailSubmit')
  await other.waitForSelector('#accountPanel')
  assert.equal(await other.textContent('#profileLabel'), 'Vinter')
  assert.equal(await other.isVisible('#backupProfile'), false)
  if (process.env.SHOTS) await other.screenshot({ path: process.env.SHOTS + '/account.jpg' })
  const saved = await other.evaluate(() => JSON.parse(localStorage['lommehopp-wardrobe-v1']))
  assert.equal(saved.outfit.colors.suit, 3)
  assert.deepEqual(saved.slots[0], saved.outfit)
  const returning = await browser.newPage({ locale: 'en-US', viewport: { width: 390, height: 844 } })
  // Separate local client addresses keep these tests within the real per-IP limits.
  await returning.setExtraHTTPHeaders({ 'x-real-ip': '127.0.0.2' })
  returning.setDefaultTimeout(12000)
  await returning.addInitScript(() => {
    localStorage.sound = 'off'
  })
  await returning.goto(url)
  await returning.click('#welcome')
  await returning.click('#pickerProfile')
  assert.equal(await returning.textContent('#emailTitle'), 'Sign in')
  await returning.click('#byCode')
  await returning.fill('#profileCode', 'invalid')
  await returning.click('#emailSubmit')
  assert.equal(await returning.textContent('#emailDialog [role=status]'), 'Check the player code.')
  await returning.click('#byEmail')
  await returning.click('#emailCancel')
  await returning.waitForSelector('#emailDialog', { state: 'detached' })
  assert.equal(await returning.evaluate(() => localStorage.getItem('lh-player-v1')), null)
  await returning.click('#pickerProfile')
  await inbox.confirm(returning, 'vinter@example.com')
  await returning.waitForSelector('#accountPanel')
  assert.equal(await returning.textContent('#pickerProfile span'), 'Vinter')
  assert.equal(await returning.textContent('#profileLabel'), 'Vinter')
  assert.deepEqual(await returning.evaluate(() => JSON.parse(localStorage['lommehopp-wardrobe-v1'])), saved)
  await returning.reload()
  await returning.click('#welcome')
  await returning.waitForFunction(
    () => document.querySelector('#pickerProfile span').textContent === 'Vinter',
  )
  await returning.close()
  // Returning players can authenticate without a nickname, even from a room link.
  const home = url + '/fjordrush.html'
  const setup = await fetch(url + '/api/profile', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + 'c'.repeat(64), 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'register', name: 'Ola', ...(await inbox.proof('ola@example.com')) }),
  })
  assert.equal(setup.status, 200)
  const host = await browser.newPage({ locale: 'nb-NO' })
  const guest = await browser.newPage({
    locale: 'en-US',
    viewport: { width: 390, height: 844 },
    hasTouch: true,
  })
  await host.setExtraHTTPHeaders({ 'x-real-ip': '127.0.0.3' })
  await guest.setExtraHTTPHeaders({ 'x-real-ip': '127.0.0.4' })
  for (const p of [host, guest]) {
    p.setDefaultTimeout(12000)
    p.on('pageerror', (e) => errors.push(e.message))
    await p.addInitScript(() => {
      localStorage.sound = 'off'
    })
  }
  await host.goto(home)
  await host.click('#rushLogin')
  await host.click('#byCode')
  await host.fill('#profileCode', code)
  await host.click('#emailSubmit')
  await host.waitForSelector('#emailDialog', { state: 'detached' })
  assert.equal(await host.inputValue('#nick'), 'Vinter')
  await host.click('#private')
  await host.waitForSelector('#ready')
  await guest.goto(host.url())
  await guest.tap('#public')
  await guest.tap('#rushRegister')
  assert.equal(await guest.isVisible('#rushLoginJoin'), true)
  assert.equal(await guest.isVisible('#rushRegister'), true)
  await guest.tap('#rushLoginJoin')
  await inbox.confirm(guest, 'ola@example.com')
  await guest.waitForSelector('#ready')
  assert.equal(host.url(), guest.url())
  await host.waitForSelector('#roster button:nth-child(2)')
  await guest.close()
  await host.close()
  await other.tap('#accountPanel summary')
  other.once('dialog', (d) => d.accept())
  await other.tap('#deleteProfile')
  await inbox.confirm(other, 'vinter@example.com')
  await other.waitForSelector('#registerProfile')
  assert.equal(await other.textContent('#profileLabel'), 'Logg inn')
  await p.tap('#menuButton')
  await p.tap('#openProfile')
  await p.waitForSelector('#registerProfile')
  // A previously earned color can remain in a local outfit and in a saved slot.
  await p.evaluate(() => {
    const wardrobe = JSON.parse(localStorage['lommehopp-wardrobe-v1'])
    wardrobe.outfit.colors.head = 8
    wardrobe.slots[0].colors.head = 9
    localStorage['lommehopp-wardrobe-v1'] = JSON.stringify(wardrobe)
  })
  await p.fill('#profileName', 'Vinter')
  await p.tap('#registerProfile')
  await inbox.confirm(p, 'vinter@example.com')
  await p.waitForSelector('#backupProfile')
  const fresh = await p.evaluate(() => JSON.parse(localStorage['lh-profile-v1']))
  assert.equal(fresh.wardrobe.outfit.colors.suit, 3)
  assert.equal(fresh.wardrobe.outfit.colors.head, 0)
  assert.equal(fresh.wardrobe.slots[0].colors.head, 0)
  await p.tap('#profileSettings summary')
  p.once('dialog', (d) => d.accept())
  await p.tap('#logoutProfile')
  assert.equal(await p.textContent('#profileLabel'), 'Logg inn')
  for (const [w, h] of [
    [320, 568],
    [844, 390],
    [768, 1024],
  ]) {
    const tab = await open(w, h)
    await tab.tap('#emailCancel')
    await tab.close()
  }
  assert.deepEqual(errors, [])
  console.log('Guest, registration, both sign-in methods, gear sync, invited room, deletion and touch passed')
} finally {
  await browser.close()
  stop()
  app.close()
}
