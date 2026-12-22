import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'

test('Café chain follows the live frame above the touch controls', async (t) => {
  const server = await createServer({
    configFile: false,
    define: { __RUSH_ENABLED__: 'false' },
    optimizeDeps: { noDiscovery: true },
    server: { host: '127.0.0.1', port: 0, hmr: false },
  })
  t.after(() => server.close())
  await server.listen()
  const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] })
  t.after(() => browser.close())
  for (const backend of ['webgpu', 'webgl']) {
    await t.test(backend, async (t) => {
      const page = await browser.newPage({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 740 } })
      t.after(() => page.close())
      const errors = []
      page.on('pageerror', e => errors.push(e.message))
      await page.goto(server.resolvedUrls.local[0] + 'krasj.html?debug=1&renderer=' + backend)
      await page.waitForFunction(() => window.__GAME__?.ready)
      for (const viewport of [{ width: 390, height: 740 }, { width: 640, height: 340 }]) {
        await page.setViewportSize(viewport)
        const result = await page.evaluate(async () => {
          const game = window.__GAME__
          game.setPaused(true)
          game.setScene('interior')
          const cafe = game.camera
          game.setScene('pier')
          const pier = game.camera
          game.setScene('interior')
          // Composed at 70 and 66 degrees or more, then photographed from up to
          // 1.6 times as far outdoors and 1.15 times indoors (src/long-lens.js).
          const photographed = (fov, reach) => (Math.atan(Math.tan((fov * Math.PI) / 360) / reach) * 360) / Math.PI
          if (pier.fov < photographed(70, 1.6) || cafe.fov < photographed(66, 1.15)) throw Error('Chain did not widen the camera')
          if (game.camera.fov !== cafe.fov) throw Error('Camera changed after seek')
          await document.fonts.ready
          const num = id => Number(document.getElementById(id).textContent.replace(/\D/g, ''))
          const rect = id => document.getElementById(id).getBoundingClientRect()
          const { rate, hits, score, secondary } = game.state
          return {
            backend: game.perf.backend, rate, secondary,
            expected: [score, hits, secondary],
            shown: [num('score'), num('broken'), num('liveSecondary')],
            clear: rect('combo').top > innerHeight / 2 && rect('combo').bottom < rect('paddles').top,
          }
        })
        assert.equal(result.backend, backend)
        assert.ok(result.rate <= 0.4 && result.secondary > 0)
        assert.deepEqual(result.shown, result.expected)
        assert.ok(result.clear)
      }
      await page.evaluate(() => window.__GAME__.setPaused(false))
      await page.waitForFunction(() => window.__GAME__.state.tick > 540)
      assert.ok(await page.evaluate(() => window.__GAME__.state.rate <= 0.4))
      assert.deepEqual(errors, [])
    })
  }
})
