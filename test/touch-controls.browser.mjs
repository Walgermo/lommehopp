import assert from 'node:assert/strict'
import test from 'node:test'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { build } from 'vite'
import { createApp } from '../server.mjs'

test('touch steering stays at both edges through rotation, pause and retry', async (t) => {
  const dist = await mkdtemp(join(tmpdir(), 'ski-pad-'))
  t.after(() => rm(dist, { recursive: true, force: true }))
  await build({ envDir: false, logLevel: 'error', build: { outDir: dist } })
  const server = createApp({ dbPath: ':memory:', dist })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] })
  t.after(() => browser.close())
  for (const mode of ['krasj', 'triksparken', 'vannsklie', 'hytta']) {
    await t.test(mode, async (t) => {
      const page = await browser.newPage({
        viewport: { width: 390, height: 844 },
        locale: 'nb-NO',
        isMobile: true,
        hasTouch: true,
      })
      t.after(() => page.close())
      await page.addInitScript(() => Object.assign(localStorage, { nick: 'Ski', sound: 'off' }))
      const cdp = await page.context().newCDPSession(page)
      await page.goto(
        'http://127.0.0.1:' + server.address().port + '/' + mode + '.html?debug=1&renderer=webgl',
      )
      // Loading can take over 30 s on a hosted runner (software rendering), so it gets its own
      // limit instead of eating into the tap's. The page is ready when the phase says so and
      // the start button is enabled (Krasj never disables it, Triksparken starts in 'ready').
      await page.waitForFunction(
        () => document.body.dataset.phase === 'ready' && !document.getElementById('drop').disabled,
        null,
        { timeout: 120000 },
      )
      await page.tap('#drop')
      await page.waitForSelector('.ski-pad button')
      await page.waitForFunction(() => __GAME__.state.tick >= 24)
      await page.evaluate(() => __GAME__.setPaused(true))
      const retry = mode === 'hytta' ? '#reset' : '#quickRetry'
      for (const [width, height, inset] of [
        [320, 568, 0],
        [568, 320, 44],
        [820, 1180, 0],
      ]) {
        await page.setViewportSize({ width, height })
        await cdp.send('Emulation.setSafeAreaInsetsOverride', {
          insets: { left: inset, right: inset, bottom: 24, top: 0 },
        })
        const keys = await page.locator('.ski-pad button').evaluateAll((buttons) =>
          buttons
            .map((button) => {
              const { left, right, width, height, top, bottom } = button.getBoundingClientRect()
              const hit = document.elementFromPoint(left + width / 2, top + height / 2)
              return {
                left,
                right,
                width,
                height,
                bottom,
                bit: +button.dataset.bit,
                hit: button.contains(hit),
              }
            })
            .sort((a, b) => a.left - b.left),
        )
        assert.deepEqual(
          keys.map((key) => key.bit),
          keys.length === 4 ? [4, 2, 1, 8] : [4, 2, 1, 16, 8],
        )
        for (const [i, key] of keys.entries()) {
          assert.ok(key.width >= 44 && key.height >= 44 && key.hit)
          assert.ok(key.left >= inset && key.right <= width - inset && key.bottom <= height - 24)
          if (i) assert.ok(key.left >= keys[i - 1].right + 4)
        }
      }
      await page.tap(retry)
      await page.waitForFunction(() => __GAME__.state.tick < 24)
      await page.tap('#pause')
      assert.equal(await page.isVisible('.ski-pad button'), false)
      await page.tap('#resume')
      await page.waitForSelector('.ski-pad button')
    })
  }
})
