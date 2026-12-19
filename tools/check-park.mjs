// Build with --mode public, then run this against that build. Never use an
// external score API: every check, including the browser, shares a fresh vault.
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
  browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] })
  const page = await browser.newPage({ locale: 'nb-NO', viewport: { width: 800, height: 670 }, reducedMotion: 'reduce' })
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
    localStorage.sound = 'off'
    localStorage.jumperType = 'alpine'
  })
  await page.goto(base + '/#modus')
  await page.click('[data-preview=triksparken]')
  await page.waitForURL(base + '/triksparken.html')
  await page.click('#drop:enabled')
  await page.fill('#nick', 'Pia')
  const ticket = page.waitForResponse('**/api/ticket?sport=park')
  await page.click('#confirm')
  const issued = await ticket
  assert.equal(issued.status(), 200)
  assert.equal(issued.request().postDataJSON().model, 'alpine')
  const saved = page.waitForResponse('**/api/scores?sport=park', { timeout: 90000 })
  for (const keys of [['ArrowDown'], ['ArrowLeft'], ['ArrowUp', 'ArrowRight']]) {
    await page.waitForSelector('body[data-phase=run]')
    for (const key of keys) await page.keyboard.down(key)
    await page.waitForFunction(() =>
      document.getElementById('reward').textContent.includes('Slipp for landing'),
    )
    await page.waitForTimeout(140)
    for (const key of keys) await page.keyboard.up(key)
    await page.waitForFunction(() => document.getElementById('reward').textContent.startsWith('+'))
  }
  const response = await saved
  assert.equal(response.status(), 200)
  const { ms, rank, details } = await response.json()
  assert.ok(ms > 0 && ms === details.total)
  assert.equal(rank, 1)
  assert.deepEqual(details.results.map((j) => j.backwards), [false, true, true])
  assert.deepEqual(
    details.results.map((j) => [j.flips, j.spins, j.multiplier]),
    [
      [1, 0, 1],
      [0, 0.5, 1.5],
      [-1, -1, 2],
    ],
  )
  await page.waitForFunction(() => document.getElementById('status').textContent.startsWith('Lagret'))
  const points = async (selector) => Number((await page.textContent(selector)).replace(/\D/g, ''))
  assert.equal(details.results[1].switchBonus, 20)
  assert.match(await page.innerText('#results'), /Baklengs \+20 %/i)
  assert.equal(await points('#total'), ms)
  assert.equal(await points('#best'), ms)
  await page.click('#ranking')
  for (const period of ['day', 'week', 'all']) {
    const read = page.waitForResponse('**/api/scores?sport=park&period=' + period)
    await page.click('[data-period="' + period + '"]')
    assert.equal((await read).status(), 200)
    await page.waitForSelector('#scores .me[data-rank="1"]')
    assert.equal(await points('#scores .me strong'), ms)
  }
  await page.click('#board .close')
  await page.click('#results a[href="/#modus"]')
  await page.click('[data-preview=fjellside]')
  await page.click('#menuButton')
  await page.click('#leaders')
  await page.waitForFunction(() => document.getElementById('parkCount').textContent === '1')
  assert.deepEqual(errors, [])
  console.log('Triksparken passed', ms, 'points, three jumps, all three periods and daily stats')
} finally {
  await browser?.close()
  app.close()
}
