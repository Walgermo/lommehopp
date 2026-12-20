import assert from 'node:assert/strict'
import test from 'node:test'
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { eventDemo } from './pond-demo.mjs'

test('pond practice preserves route films, course records and the original replay', async (t) => {
  const server = await createServer({
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { host: '127.0.0.1', port: 0, hmr: false },
  })
  t.after(() => server.close())
  await server.listen()
  const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] })
  t.after(() => browser.close())
  const tapes = Object.fromEntries(
    ['YY', 'BY', 'YB', 'BB'].map((id) => [id, eventDemo('bay', 'BY', id).film]),
  )
  for (const [backend, locale, width, height] of [
    ['webgpu', 'en-US', 1024, 768],
    ['webgl', 'nb-NO', 390, 844],
  ]) {
    await t.test(backend, async (t) => {
      const p = await browser.newPage({ viewport: { width, height }, locale, reducedMotion: 'reduce' })
      t.after(() => p.close())
      const errors = []
      p.on('pageerror', (e) => errors.push(e.message))
      p.on('request', (r) => {
        if (/\/api\/(scores|ticket)/.test(r.url())) errors.push(r.url())
      })
      await p.addInitScript((films) => {
        Object.assign(localStorage, {
          nick: 'Skier',
          music: 'off',
          sound: 'off',
          'pond-routes-v1-BY-bay-skier': JSON.stringify(films),
          'pond-film-v2-BY-bay-skier': JSON.stringify(films.BY),
        })
        // Advance the fixed-step simulation at 5 Hz, preserving the real controls.
        const raf = window.requestAnimationFrame.bind(window)
        let clock = 0
        window.requestAnimationFrame = (fn) =>
          raf((now) => {
            if (fn.name !== 'loop') return fn(now)
            if (!['play', 'replay'].includes(document.body.dataset.phase)) clock = 0
            else clock = (clock || now) + 200
            fn(clock || now)
          })
      }, tapes)
      await p.goto(server.resolvedUrls.local[0] + 'vannsklie.html?renderer=' + backend + '#fortsett-stille')
      await p.waitForFunction(() => window.__GAME__?.ready)
      assert.equal(await p.evaluate(() => __GAME__.perf.backend), backend)
      await p.selectOption('#pondLayout', 'bay')
      await p.selectOption('#pondFormat', 'BY')
      assert.equal(await p.locator('#pondRoute option').count(), 4)
      await p.selectOption('#pondRoute', 'YY')
      for (const [w, h] of [
        [320, 568],
        [568, 320],
        [width, height],
      ]) {
        await p.setViewportSize({ width: w, height: h })
        assert.ok(
          await p.locator('#lodge').evaluate((el) => {
            const rect = el.getBoundingClientRect()
            return ['pondRoute', 'drop'].every((id) => {
              const box = document.getElementById(id).getBoundingClientRect()
              return box.width > 0 && box.right <= rect.right && box.bottom <= rect.bottom
            })
          }),
          'Route selector and launch button fit ' + w + '×' + h,
        )
      }
      const records = () =>
        p.evaluate(() => Object.entries(localStorage).filter(([k]) => k.startsWith('pond-')))
      await p.click('#drop')
      await p.waitForSelector('#results[open]')
      const before = await records()
      const score = await p.textContent('#total')
      await p.click('#trainGate')
      await p.waitForSelector('#practiceResult[open]')
      await p.click('#trainAgain')
      await p.waitForSelector('#practiceResult[open]')
      await p.keyboard.press('Escape')
      await p.waitForSelector('#results[open]')
      await p.click('#gateSummary')
      await p.click('#reviewGate')
      await p.waitForSelector('#results[open]')
      assert.equal(await p.textContent('#total'), score)
      await p.click('#backToCourse')
      assert.equal(await p.inputValue('#pondRoute'), 'YY')
      await p.selectOption('#pondFormat', 'sprint')
      assert.ok(await p.isHidden('#ghostToggle'))
      await p.selectOption('#pondLayout', 'classic')
      assert.ok(await p.isVisible('#leaders'))
      assert.ok(await p.isHidden('#pondFormat'))
      assert.deepEqual(await records(), before)
      assert.deepEqual(errors, [])
    })
  }
})
