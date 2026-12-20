import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'

test('park practice leaves the signed result, replay, stamps and personal best intact', async (t) => {
  const server = await createServer({
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { host: '127.0.0.1', port: 0, hmr: false },
  })
  t.after(() => server.close())
  await server.listen()
  const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] })
  t.after(() => browser.close())
  for (const [backend, locale, width, height] of [
    ['webgl', 'en-US', 390, 844],
    ['webgpu', 'nb-NO', 1280, 720],
  ]) {
    await t.test(backend, async (t) => {
      const page = await browser.newPage({ viewport: { width, height }, locale, reducedMotion: 'reduce' })
      t.after(() => page.close())
      const errors = [],
        calls = []
      page.on('pageerror', (e) => errors.push(e.message))
      await page.route('**/api/**', (route) => {
        const path = new URL(route.request().url()).pathname
        calls.push(path)
        return route.fulfill({
          json:
            path === '/api/ticket'
              ? { ticket: 'test.park' }
              : path === '/api/scores'
                ? { name: 'Skier', ms: 0, rank: 1 }
                : {},
        })
      })
      await page.addInitScript(() => {
        Object.assign(localStorage, { nick: 'Skier', music: 'off', sound: 'off' })
        // Advance simulation frames at 10 Hz. Keep actual input, drawing, and dialogs.
        const raf = window.requestAnimationFrame.bind(window)
        let clock = 0
        window.requestAnimationFrame = (fn) =>
          raf((now) => {
            if (fn.name !== 'loop' || document.body.dataset.phase !== 'run') {
              if (fn.name === 'loop') clock = 0
              return fn(now)
            }
            clock = (clock || now) + 100
            fn(clock)
          })
      })
      await page.goto(server.resolvedUrls.local[0] + 'triksparken.html?renderer=' + backend)
      await page.waitForFunction(() => window.__GAME__?.ready)
      assert.equal(await page.evaluate(() => __GAME__.perf.backend), backend)
      async function check(id) {
        await page.waitForSelector('#' + id)
        if (process.env.PARK_SCREEN)
          await page.screenshot({ path: process.env.PARK_SCREEN + '/' + backend + '-' + id + '.png' })
        assert.equal(
          await page.locator('#' + id).evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
          true,
          id,
        )
      }
      await check('intro')
      if (backend === 'webgl') {
        const nick = page.locator('#name')
        await nick.evaluate((el) => {
          el.textContent = 'W'.repeat(16)
        })
        for (const size of [320, 701, 960]) {
          await page.setViewportSize({ width: size, height })
          assert.ok(
            await page.locator('#intro').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
            String(size),
          )
        }
        await nick.evaluate((el) => {
          el.textContent = 'Skier'
        })
        await page.setViewportSize({ width, height })
      }
      await page.click('#judgePreview')
      await check('judges')
      assert.equal(await page.locator('#judgeList li').count(), 3)
      assert.equal(
        await page.textContent('#judgeTitle'),
        backend === 'webgl' ? 'Daily scorecard' : 'Dagens dommerkort',
      )
      await page.click('#judgeBack')
      await page.click('#drop')
      await check('results')
      await page.waitForFunction(() => document.getElementById('status').textContent.includes('1'))
      const record = () =>
        page.evaluate(() => [
          localStorage['park-best-skier'],
          localStorage['park-stamps-v1-skier'],
          localStorage['lh-habit-runs-v1'],
          document.querySelector('#total').textContent,
        ])
      const before = await record()
      assert.ok(before[1])
      await page.click('#judgeSummary')
      await page.click('#judgeBack')
      await page.evaluate(() => {
        document.querySelector('#jumps button').click()
        document.getElementById('pause').click()
      })
      await page.click('#reset')
      await check('results')
      // Release on the first green frame, even on machines where a
      // Playwright round trip takes more than a simulated second.
      await page.evaluate(() => {
        const cue = document.querySelector('#trick')
        const observe = new MutationObserver(() => {
          if (cue.hidden || !cue.classList.contains('good')) return
          dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowDown' }))
          observe.disconnect()
        })
        observe.observe(cue, { attributes: true })
        document.querySelectorAll('#jumps button')[2].click()
        dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowDown' }))
      })
      await check('practiceMark')
      await check('practiceResult')
      assert.ok(await page.evaluate(() => __GAME__.state.score > 0))
      await page.click('#practiceAgain')
      await check('practiceResult')
      await page.click('#practiceBack')
      await check('results')
      await page.click('#replay')
      await check('film')
      await page.click('#exitReplay')
      await check('results')
      assert.deepEqual(await record(), before)
      assert.deepEqual(
        calls.filter((path) => path === '/api/ticket' || path === '/api/scores'),
        ['/api/ticket', '/api/scores'],
      )
      assert.deepEqual(errors, [])
    })
  }
})
