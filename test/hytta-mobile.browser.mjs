import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'

test('touch Extreme plays the complete course on phones and tablets', async (t) => {
  const server = await createServer({
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { host: '127.0.0.1', port: 0, hmr: false },
  })
  t.after(() => server.close())
  await server.listen()
  const browser = await chromium.launch({
    channel: 'chrome',
    args: ['--mute-audio', '--enable-unsafe-webgpu'],
  })
  t.after(() => browser.close())
  for (const backend of ['webgl', 'webgpu']) {
    await t.test(backend, async (t) => {
      const phone = backend === 'webgl'
      const width = phone ? 390 : 1024,
        height = phone ? 844 : 1366
      const page = await browser.newPage({
        hasTouch: true,
        isMobile: true,
        deviceScaleFactor: phone ? 3 : 2,
        viewport: { width, height },
        locale: phone ? 'nb-NO' : 'en-US',
        reducedMotion: phone ? 'no-preference' : 'reduce',
      })
      t.after(() => page.close())
      const errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      page.on('console', (m) => {
        if (m.type() === 'error' || /validation error|invalid_operation|device lost/i.test(m.text()))
          errors.push(m.text().slice(0, 250))
      })
      const ready = (targets) =>
        page.waitForFunction((n) => window.__GAME__?.ready && __GAME__.state.targets === n, targets)
      const phase = (value) => page.waitForFunction((v) => __GAME__.state.phase === v, value)
      await page.goto(server.resolvedUrls.local[0] + 'hytta.html?renderer=' + backend)
      await ready(278)
      assert.ok(await page.isHidden('#metal'))
      await page.evaluate(() => localStorage.setItem('hytta.launch.best', '1234'))
      await page.tap('#stress')
      await ready(598)
      assert.equal(await page.evaluate(() => __GAME__.perf.backend), backend)
      assert.equal(await page.locator('#view').getAttribute('data-graphics-tier'), 'portable')
      assert.ok(await page.locator('#view').evaluate((c) => c.width * c.height <= 1000000))
      await page.setViewportSize({ width: height, height: width })
      await page.tap('#drop')
      const cdp = await page.context().newCDPSession(page)
      const button = await page.locator('[data-bit="1"]').boundingBox()
      assert.ok(button && button.width >= 44 && button.height >= 44)
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [
          {
            x: button.x + button.width / 2,
            y: button.y + button.height / 2,
          },
        ],
      })
      await page.waitForFunction(() => __GAME__.state.angle === 22)
      await page.waitForFunction(() => __GAME__.state.launched)
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      await phase('result')
      const run = await page.evaluate(() => __GAME__.state)
      assert.ok(run.chimneyAt > 0)
      assert.equal(run.score, 25016)
      assert.equal(await page.evaluate(() => localStorage.getItem('hytta.launch.best')), '1234')
      await page.tap('#replay')
      await page.waitForFunction(() => __GAME__.state.phase === 'replay' && __GAME__.state.shot === 'nordlys')
      await page.tap('#exitReplay')
      await phase('result')
      await page.tap('#again')
      await phase('run')
      await page.setViewportSize({ width, height })
      await page.tap('#pause')
      await phase('paused')
      await page.tap('#resume')
      await phase('result')
      const neutral = await page.evaluate(() => __GAME__.state)
      assert.deepEqual([neutral.score, neutral.broken], [107412, 430])
      await page.reload()
      await ready(598)
      assert.ok(await page.isVisible('#watchBest'))
      await page.tap('#stress')
      await ready(278)
      assert.equal(new URL(page.url()).searchParams.get('renderer'), backend)
      assert.equal(await page.evaluate(() => localStorage.getItem('hytta.metal.best')), '107412')
      assert.deepEqual(errors, [])
    })
  }
})
