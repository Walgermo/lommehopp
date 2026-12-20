import assert from 'node:assert/strict'
import test from 'node:test'
import { chromium } from 'playwright'
import { createServer } from 'vite'

test('pause keeps the run, focus and audio state through nested menus', async (t) => {
  const server = await createServer({
    configFile: false,
    define: { __RUSH_ENABLED__: 'true' },
    optimizeDeps: { noDiscovery: true },
    server: { host: '127.0.0.1', port: 0, hmr: false },
  })
  t.after(() => server.close())
  await server.listen()
  const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] })
  t.after(() => browser.close())
  for (const [route, launch, pause, menu] of [
    ['triksparken', '#drop', '#pause', '#pauseMenu'],
    ['vannsklie', '#drop', '#pause', '#pauseMenu'],
    ['fjordrush', '#trial', '#menu', '#settings'],
  ]) {
    await t.test(route, async (t) => {
      const page = await browser.newPage({
        viewport: { width: 390, height: 844 },
        locale: 'en-US',
        hasTouch: true,
        reducedMotion: 'reduce',
      })
      t.after(() => page.close())
      const errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      await page.route('**/api/**', (r) => r.fulfill({ json: { ticket: 'test.pause' } }))
      await page.addInitScript(() =>
        Object.assign(localStorage, { nick: 'Skier', music: 'off', sound: 'on' }),
      )
      await page.goto(server.resolvedUrls.local[0] + route + '.html?renderer=webgl#fortsett-stille')
      await page.waitForFunction(() => window.__GAME__?.ready)
      assert.equal(await page.evaluate(() => window.__GAME__.perf.backend), 'webgl')
      assert.equal(new URL(page.url()).search, '?renderer=webgl')
      assert.equal(new URL(page.url()).hash, '')
      if (route === 'triksparken') {
        for (const width of [951, 1024, 1280, 1751]) {
          await page.setViewportSize({ width, height: 768 })
          const button = await page.locator('#modeShortcut').boundingBox()
          const profile = await page.locator('#progress').boundingBox()
          assert.ok(button.x + button.width <= profile.x, 'Mode switch covers the jump profile at ' + width)
        }
        await page.setViewportSize({ width: 390, height: 844 })
      }
      await page.tap(launch)
      await page.tap(pause)
      const panel = page.locator(menu)
      await panel.waitFor()
      assert.equal(await page.evaluate(() => document.activeElement.id), 'resume')
      for (const [width, height] of [
        [320, 568],
        [568, 320],
        [820, 1180],
        [1280, 720],
      ]) {
        await page.setViewportSize({ width, height })
        assert.equal(
          await panel.evaluate(
            (el) =>
              el.scrollHeight <= el.clientHeight + 1 &&
              el.scrollWidth <= el.clientWidth + 1 &&
              [...el.querySelectorAll('button,summary')].every(
                (b) => !b.offsetWidth || (b.offsetWidth >= 44 && b.offsetHeight >= 44),
              ),
          ),
          true,
          width + 'px',
        )
      }
      await page.tap('#pauseMusic')
      assert.equal(await page.getAttribute('#pauseMusic', 'aria-pressed'), 'true')
      assert.equal(await page.getAttribute('#pauseSound', 'aria-pressed'), 'false')
      await page.tap('#pauseModes')
      const tiles = page.locator('#pauseChoice .slopeLinks a')
      assert.equal(await tiles.count(), 8)
      assert.equal(await tiles.first().getAttribute('href'), server.resolvedUrls.local[0] + '#fortsett-stille')
      await page.keyboard.press('Escape')
      await page.locator('#pauseChoice').waitFor({ state: 'hidden' })
      assert.equal(await panel.isVisible(), true)
      assert.equal(await page.evaluate(() => document.activeElement.id), 'pauseModes')
      await page.tap('#resume')
      await panel.waitFor({ state: 'hidden' })
      await page.tap(pause)
      assert.equal(await page.getAttribute('#pauseMusic', 'aria-pressed'), 'true')
      assert.deepEqual(errors, [])
    })
  }
})
