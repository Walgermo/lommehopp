// Render the real, tiny lacquer print against the bright morning sky.
// Run with node --test test/park-print.browser.mjs.
import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { PNG } from 'pngjs'
import { createServer } from 'vite'

// The camera follows the recorded pose. Sample ten pixels across the
// printed stripes in each column between the binding and the raised tip.
// Green separates the white stripes from both the red and navy ink.
function inkContrast({ data, width }, x0, y0, x1, y1) {
  let sum = 0
  for (let x = x0; x < x1; x++) {
    const centre = Math.floor(y0 + ((y1 - y0) * (x - x0)) / (x1 - x0))
    let low = 255
    let high = 0
    for (let y = centre - 4; y < centre + 6; y++) {
      const value = data[4 * (y * width + x) + 1]
      low = Math.min(low, value)
      high = Math.max(high, value)
    }
    sum += high - low
  }
  return sum / (x1 - x0)
}

test('Triksparken deck print retains contrast through a spin and a side-on glide', async (t) => {
  const server = await createServer({
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { host: '127.0.0.1', port: 0, hmr: false },
  })
  t.after(() => server.close())
  await server.listen()
  const browser = await chromium.launch({ channel: 'chrome' })
  t.after(() => browser.close())
  for (const backend of ['webgpu', 'webgl']) {
    await t.test(backend, async (t) => {
      const page = await browser.newPage({ viewport: { width: 960, height: 540 } })
      t.after(() => page.close())
      const errors = []
      page.on('pageerror', (error) => errors.push(error.message))
      page.on('console', (message) => {
        if (message.type() === 'error' || /validation error/i.test(message.text()))
          errors.push(message.text())
      })
      await page.route('**/probe?*', (route) =>
        route.fulfill({
          contentType: 'text/html',
          body: '<style>body{margin:0}</style><canvas width="960" height="540"></canvas>',
        }),
      )
      await page.goto(
        server.resolvedUrls.local[0] +
          'probe?renderer=' +
          backend +
          '&grafikk=kvalitet&vaer=morgen',
      )
      const active = await page.evaluate(async () => {
        const { makeView } = await import('/src/park/view.js')
        const { createRun, step, lips, HZ } = await import('/src/park/physics.js')
        const canvas = document.querySelector('canvas')
        const draw = await makeView(canvas)
        const run = createRun()
        draw(run, 0, 'ready')
        window.drawTrick = (distance) => {
          while (!run.done && run.s < distance) {
            const pop = !run.air && lips[0] - run.s < 1.5
            const spin = run.flight > 0 && run.flight < 0.8
            step(run, (pop ? 16 : 0) | (spin ? 4 : 0))
          }
          draw(run, run.tick / HZ, 'run')
        }
        return canvas.dataset.rendererBackend
      })
      assert.equal(active, backend)
      await page.evaluate(() => window.drawTrick(51))
      const spin = inkContrast(PNG.sync.read(await page.screenshot()), 351, 341, 400, 325)
      await page.evaluate(() => window.drawTrick(70))
      const glide = inkContrast(PNG.sync.read(await page.screenshot()), 460, 320, 500, 328)
      assert.ok(spin > 86, 'print washed out in rotation, contrast ' + spin)
      assert.ok(glide > 106, 'print washed out in flight, contrast ' + glide)
      assert.deepEqual(errors, [])
    })
  }
})
