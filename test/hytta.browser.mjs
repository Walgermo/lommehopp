import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'

test('Hytta renders both entries, every room and the hearth without shader errors', async (t) => {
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
  for (const backend of ['webgpu', 'webgl']) {
    await t.test(backend, async (t) => {
      const touch = backend === 'webgl'
      const page = await browser.newPage({
        viewport: touch ? { width: 390, height: 844 } : { width: 1280, height: 720 },
        hasTouch: touch,
        isMobile: touch,
        reducedMotion: touch ? 'reduce' : 'no-preference',
      })
      t.after(() => page.close())
      const errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      page.on('console', (msg) => {
        if (msg.type() === 'error' || /GL_INVALID|validation error/i.test(msg.text()))
          errors.push(msg.text().slice(0, 240))
      })
      await page.goto(server.resolvedUrls.local[0] + 'hytta.html?debug=1&renderer=' + backend)
      await page.waitForFunction(() => window.__GAME__?.ready)
      assert.equal(await page.evaluate(() => window.__GAME__.perf.backend), backend)
      const states = await page.evaluate(async () => {
        const g = window.__GAME__
        g.setPaused(true)
        const result = {}
        for (const name of g.scenes) {
          g.setScene(name)
          await new Promise(requestAnimationFrame)
          result[name] = { ...g.state, triangles: g.perf.render.triangles }
        }
        g.setScene('ready')
        g.setPaused(false)
        return result
      })
      for (const r of Object.values(states)) assert.ok(r.triangles > 10000)
      assert.ok(states.ready.s < -30)
      assert.equal(states.lip.launched, false)
      assert.ok(states.window.launched && states.window.speed > 23)
      assert.equal(states.impact.shot, touch ? 'chase' : 'impact')
      assert.equal(states.cascade.shot, touch ? 'chase' : 'wide')
      assert.equal(states.result.shot, touch ? 'chase' : 'finish')
      if (touch) assert.equal(states.impact.rate, 1)
      else assert.ok(states.impact.rate < 0.4)
      assert.equal(states.window.broken, 0)
      assert.equal(states.side.broken, 1)
      assert.equal(states.impact.platters, 1)
      assert.ok(states.feast.secondary > 10)
      assert.ok(states.cascade.broken > states.feast.broken)
      assert.equal(states.result.platters, 6)
      assert.ok(states.result.secondary >= 60)
      assert.ok(states.result.done)
      assert.equal(await page.evaluate(() => localStorage.getItem('hytta.launch.best')), null)
      const press = (id) => (touch ? page.tap(id) : page.click(id))
      await press('#drop')
      await page.waitForFunction(() => window.__GAME__.state.s > 2)
      await press('#pause')
      const tick = await page.evaluate(() => window.__GAME__.state.tick)
      await page.waitForTimeout(100)
      assert.equal(await page.evaluate(() => window.__GAME__.state.tick), tick)
      await press('#resume')
      await page.waitForFunction((t) => window.__GAME__.state.tick > t, tick)
      // Bring the left sofa into frame, then leave the set behind.
      await page.evaluate(() => window.__GAME__.setScene('lounge'))
      await page.waitForFunction(
        () => {
          const { tvPlaying, tvTime, s } = window.__GAME__.state
          return tvPlaying && tvTime > 0 && s < 32
        },
        null,
        { timeout: 5000 },
      )
      await press('#pause')
      assert.equal(await page.evaluate(() => window.__GAME__.state.tvPlaying), false)
      await press('#resume')
      await page.waitForFunction(() => window.__GAME__.state.tvPlaying)
      await page.evaluate(() => window.__GAME__.setScene('finale'))
      assert.equal(await page.evaluate(() => window.__GAME__.state.tvPlaying), false)
      // Commit the high line, then try to change it after takeoff.
      await press('#reset')
      await page.keyboard.down('ArrowUp')
      await page.waitForFunction(() => window.__GAME__.state.angle > 12)
      await page.keyboard.press('KeyR')
      await page.waitForFunction(() => window.__GAME__.state.angle > 12 && window.__GAME__.state.s < -30)
      await page.keyboard.press('Escape')
      await page.keyboard.press('Escape')
      await page.waitForFunction(() => window.__GAME__.state.launched)
      await page.keyboard.up('ArrowUp')
      await page.keyboard.down('ArrowRight')
      await page.keyboard.down('ArrowDown')
      assert.equal(await page.locator('#paddles').isHidden(), true)
      await page.waitForFunction(() => window.__GAME__.state.s > 23)
      const high = await page.evaluate(() => window.__GAME__.state)
      assert.equal(high.angle, 22)
      assert.equal(high.x, 0)
      await page.keyboard.up('ArrowRight')
      await page.keyboard.up('ArrowDown')
      await page.keyboard.press('KeyR')
      await page.waitForFunction(() => window.__GAME__.state.s < -30)
      assert.equal(await page.evaluate(() => window.__GAME__.state.angle), 9)
      assert.deepEqual(errors, [])
    })
  }
})
