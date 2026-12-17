import { advanceCountdown } from './advance-countdown.mjs'
// Exercise a real run on the reported mountain. Only contact the in-memory server.
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { gameClock } from '../test/attempt.mjs'
import { createApp } from '../server.mjs'

const app = createApp({ dbPath: ':memory:', attemptNow: gameClock() })
app.listen(0, '127.0.0.1')
await once(app, 'listening')
const base = 'http://127.0.0.1:' + app.address().port
const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] })
try {
  const page = await browser.newPage({
    locale: 'nb-NO',
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  })
  page.setDefaultTimeout(9000)
  await page.addInitScript(() => {
    localStorage.nick = 'Prøvetur'
    localStorage.sound = 'off'
    window.requestAnimationFrame = (f) => (window.paint = f)
  })
  let tickets = 0,
    offline = false,
    lost = false
  await page.route('**/api/ticket*', (route) => (++tickets === 1 ? route.abort() : route.continue()))
  await page.route('**/api/scores*', async (route) => {
    if (route.request().method() === 'POST') {
      if (offline) return route.abort()
      if (!lost && !route.request().url().includes('scoring=fall')) {
        lost = true
        assert.equal((await route.fetch()).status(), 200)
        return route.abort()
      }
    }
    return route.continue()
  })
  const frame = (n) =>
    page.evaluate((n) => {
      for (let i = 0; i < n; i++) window.paint((window.now = (window.now || performance.now()) + 90))
      return document.body.dataset.mode
    }, n)
  const run = async () => {
    await page.goto(base + '/?fri=315814')
    await page.waitForFunction(() => window.paint, null, { polling: 40 })
    await frame(2)
    await page.tap('#welcome')
    await page.tap('#drop')
    await advanceCountdown(page)
    for (let n = 0; n < 48; n++) if ((await frame(12)) === 'result') return
    assert.fail('Missing result')
  }
  const waitQueue = (n) =>
    page.waitForFunction(
      (count) => Object.keys(localStorage).filter((k) => k.startsWith('lh-outbox-')).length === count,
      n,
      { polling: 100 },
    )
  const stats = async () => (await fetch(base + '/api/scores?stats=today')).json()
  await run()
  await page.getByText(/Lagret · Prøvetur/).waitFor()
  await waitQueue(0)
  assert.equal(tickets, 2)
  assert.ok(lost)
  assert.equal((await stats()).rounds.tur, 1)
  offline = true
  await run()
  await page.locator('#retryScore').waitFor()
  await waitQueue(2)
  await page.reload()
  await page.waitForFunction(() => window.paint, null, { polling: 40 })
  offline = false
  await page.evaluate(() => dispatchEvent(new Event('online')))
  await waitQueue(0)
  assert.equal(tickets, 3)
  assert.equal((await stats()).rounds.tur, 2)
  await frame(2)
  await page.tap('#welcome')
  await page.tap('#menuButton')
  await page.tap('#leaders')
  await page.tap('#todaySummary')
  assert.equal(await page.textContent('#turCount'), '2')
  await page.locator('.row.mine').waitFor()
  assert.equal(await page.locator('.row.mine').count(), 1)
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/stats.png' })
  console.log('Start retry, lost ACK, offline score and fall, reload, automatic recovery and stats passed')
} finally {
  await browser.close()
  app.close()
}
