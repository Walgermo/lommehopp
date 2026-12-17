import { advanceCountdown } from './advance-countdown.mjs'
import { chromium } from 'playwright'
import { createApp } from '../server.mjs'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { gameClock } from '../test/attempt.mjs'

const key = 'isolated-test'
const app = createApp({
  dbPath: ':memory:',
  attemptNow: gameClock(),
  adminHash: createHash('sha256').update(key).digest('hex'),
})
app.listen(0, '127.0.0.1')
await once(app, 'listening')
const base = 'http://127.0.0.1:' + app.address().port
const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] })
try {
  const ctx = await browser.newContext({ locale: 'nb-NO', viewport: { width: 1190, height: 790 } })
  await ctx.addInitScript(() => {
    if (!location.href.startsWith('http')) return
    localStorage.nick = 'Kontroll'
    window.requestAnimationFrame = (fn) => (window.paint = fn)
    window.notes = []
    window.startPulses = []
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (Math.abs(this.buffer?.duration - 1.4) < 0.001) window.notes.push(this.playbackRate.value)
      if (Math.abs(this.buffer?.duration - 0.28) < 0.0001) {
        const samples = this.buffer.getChannelData(0)
        let crossings = 0
        for (let i = 1; i < samples.length; i++) if (samples[i - 1] <= 0 && samples[i] > 0) crossings++
        window.startPulses.push(Math.round(crossings * this.playbackRate.value / this.buffer.duration))
      }
      return start.apply(this, args)
    }
  })
  const errors = []
  let scores = 0
  ctx.on('page', (page) => page.on('pageerror', (error) => errors.push(error.message)))
  ctx.on('request', (r) => {
    if (r.method() === 'POST' && r.url().includes('/api/scores')) scores++
  })
  const page = await ctx.newPage()
  await page.goto(base + '/?hopp')
  const frame = (page, n) =>
    page.evaluate((n) => {
      for (let i = 0; i < n; i++) window.paint((window.now = (window.now || performance.now()) + 90))
      return [document.body.dataset.mode, document.querySelector('#view').dataset.shot]
    }, n)
  await page.waitForFunction(() => window.paint && document.body.dataset.mode === 'ready', null, {
    polling: 50,
    timeout: 8000,
  })
  await frame(page, 2)
  await page.click('#welcome')
  await page.click('#drop')
  await page.locator('body[data-mode=run]').waitFor({ state: 'attached' })
  for (let i = 0; i < 40; i++) if ((await frame(page, 5))[0] === 'result') break
  await page.waitForSelector('#message:not(:empty)', { timeout: 6000 })
  await page.getByText(/Lagret · Kontroll/).waitFor({ timeout: 6000 })
  const seen = new Set()
  let nearFrames = 0
  if (process.env.SHOTS) await page.waitForTimeout(1600)
  for (let i = 0; i < 85; i++) {
    const [mode, shot] = await frame(page, 2)
    assert.equal(mode, 'result')
    if (shot === 'snowcam' && ++nearFrames === 6 && process.env.SHOTS)
      await page.screenshot({ path: process.env.SHOTS + '/near.jpg' })
    if (shot && !seen.has(shot)) {
      seen.add(shot)
      if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/' + shot + '.jpg' })
    }
    if (seen.size === 2 && !shot) break
  }
  assert.deepEqual([...seen], ['jumpcam', 'snowcam'])
  assert.equal(await page.evaluate(() => window.notes.length), 9)
  assert.deepEqual(await page.evaluate(() => window.startPulses), [1000])
  assert.equal(scores, 1)
  const admin = await ctx.newPage()
  await admin.goto(base + '/admin.html')
  await admin.fill('#key', key)
  await admin.click('#gate button')
  await admin.selectOption('#kind', 'points')
  const link = admin.locator('article a').first()
  await link.waitFor({ timeout: 4000 })
  const viewer = await ctx.newPage()
  await viewer.goto(new URL(await link.getAttribute('href'), base).href)
  await viewer.waitForFunction(() => document.body.dataset.mode === 'run', null, {
    polling: 50,
    timeout: 6000,
  })
  for (let i = 0; i < 50; i++) if ((await frame(viewer, 5))[0] === 'result') break
  assert.equal(await viewer.textContent('#resultTitle'), await page.textContent('#resultTitle'))
  assert.equal(scores, 1)
  assert.equal(await viewer.evaluate(() => window.notes.length), 0)
  await page.goto(base + '/')
  await page.waitForFunction(() => window.paint && document.body.dataset.mode === 'ready', null, {
    polling: 50,
  })
  await frame(page, 2)
  await page.click('#welcome')
  await page.click('[data-preview=fjellside]')
  await page.click('#drop')
  await advanceCountdown(page)
  for (let i = 0; i < 62; i++) if ((await frame(page, 5))[0] === 'result') break
  await page.getByText(/Lagret · Kontroll/).waitFor({ timeout: 6000 })
  await frame(page, 12)
  // Two notes at the line, three on the result, six for the gold chord.
  assert.equal(await page.evaluate(() => window.notes.length), 11)
  assert.deepEqual(await page.evaluate(() => window.startPulses), [580, 580, 1000])
  assert.equal(scores, 2)
  const oldCode = await page.evaluate(() => localStorage.getItem('lh-player-v1'))
  await page.evaluate(() => localStorage.removeItem('lh-player-v1'))
  await page.click('#again')
  await page.click('#drop')
  await page.waitForSelector('#player[open]', { timeout: 4000 })
  await page.click('#transfer summary')
  await page.fill('#transferCode', oldCode)
  page.once('dialog', (d) => d.accept())
  await page.click('#restoreCode')
  await advanceCountdown(page)
  assert.equal(await page.evaluate(() => localStorage.getItem('lh-player-v1')), oldCode)
  assert.deepEqual(errors, [])
  console.log(
    'Replay angles, open results, completion + gold sounds, protected moderator replay and single submission passed',
  )
} finally {
  await browser.close()
  app.close()
}
