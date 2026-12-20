// Run against a local build. No accounts, messages or score submissions.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { chromium } from 'playwright'
import { createApp } from '../server.mjs'

const app = createApp({ dbPath: ':memory:', dist: process.env.GAME_DIST })
app.listen(0, '127.0.0.1')
await once(app, 'listening')
const url = 'http://127.0.0.1:' + app.address().port
const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] })
const errors = []
try {
  for (const locale of ['nn-NO', 'de-DE']) {
    const p = await browser.newPage({
      locale,
      reducedMotion: 'reduce',
      viewport: { width: 390, height: 844 },
    })
    p.setDefaultTimeout(15000)
    p.on('pageerror', (error) => errors.push(error.message))
    await p.addInitScript(() => {
      localStorage.sound = 'off'
    })
    await p.goto(url)
    await p.click('#welcome')
    const norwegian = locale === 'nn-NO'
    assert.equal(await p.getAttribute('html', 'lang'), norwegian ? 'nb' : 'en')
    assert.equal(await p.textContent('#modeTitle'), norwegian ? 'Velg modus' : 'Choose a mode')
    assert.equal(await p.textContent('[data-preview=krasj] strong'), norwegian ? 'Krasj' : 'Crash')
    assert.equal(await p.textContent('[data-preview=vannsklie] strong'), norwegian ? 'Vannsklie' : 'Pond Skimming')
    if (!norwegian) {
      await p.click('#pickerBuilder')
      await p.waitForSelector('#collection #backToGame')
      assert.equal(await p.textContent('#collection #wear'), 'Use skier')
      await p.click('#collection #backToGame')
      await p.click('[data-preview=fjellside]')
      await p.click('#menuButton')
      await p.click('#openProfile')
      assert.equal(await p.textContent('#emailTitle'), 'Sign in')
      await p.click('#newProfile')
      await p.fill('#profileName', 'Hoppbakke')
      await p.click('#registerProfile')
      assert.equal(await p.textContent('#emailTitle'), 'Verify email')
      assert.equal(await p.inputValue('#profileName'), 'Hoppbakke')
      for (const [query, title] of [['?hopp', 'Ski Jump'], ['?fri', 'Freeride']]) {
        await p.goto(url + '/' + query)
        await p.waitForFunction(prefix => document.title.startsWith(prefix), title)
        await p.waitForSelector('#photo', { state: 'attached' })
        assert.equal(await p.getAttribute('#photo', 'aria-label'), 'Photo mode')
      }
      await p.goto(url + '/triksparken.html')
      await p.waitForSelector('#drop:enabled')
      assert.equal(await p.textContent('#drop span'), 'Release skier')
      await p.goto(url + '/spillguide.html')
      assert.equal(await p.textContent('h1'), 'How to play Lommehopp')
      assert.equal(await p.textContent('a[href="/krasj.html"]'), 'Try Crash →')
      assert.match(await p.textContent('article'), /In Crash, press H for highlights or F to replay the whole run/)
      assert.match(await p.textContent('article'), /player two can join as a guest/)
    }
    await p.close()
  }
  assert.deepEqual(errors, [])
  console.log('Language checks passed')
} finally {
  await browser.close()
  app.close()
}
