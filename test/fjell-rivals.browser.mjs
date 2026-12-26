import assert from 'node:assert/strict'
import test from 'node:test'
import { chromium } from 'playwright'
import { createServer } from 'vite'

test('Hidden rivals wait for activation except when needed for rock review', async (t) => {
  const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false } })
  t.after(() => server.close())
  await server.listen()
  const browser = await chromium.launch({ channel: 'chrome' })
  t.after(() => browser.close())
  const page = await browser.newPage()
  await page.route('**/?fjell=*', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<div class="launch"></div><div id="hud"></div><input id="slider">
        <div id="results"><div class="actions"></div></div>
        <div class="record"><label></label><span id="best"></span></div>`,
    }),
  )
  for (const trial of ['drop', 'gates', 'rock']) {
    await page.goto(server.resolvedUrls.local[0] + '?fjell=' + trial)
    const counts = await page.evaluate(async () => {
      const { setupFjell } = await import('/src/fjell.js')
      localStorage.setItem('fjell-event-ghost', 'off')
      let scheduled = 0
      // Count simulation starts without running the first slice. Repeated
      // activations must reuse the in-flight request for the chosen rival.
      window.requestAnimationFrame = () => ++scheduled
      setupFjell({ place() {} })
      const toggle = document.getElementById('fjell-ghost')
      const initial = scheduled
      toggle.click()
      toggle.click()
      toggle.click()
      const afterToggle = scheduled
      const other = document.querySelector('#fjell-rivals [aria-pressed=false]')
      other.click()
      return [initial, afterToggle, scheduled]
    })
    assert.deepEqual(counts, [trial === 'rock' ? 1 : 0, 1, 2], trial)
  }
})
