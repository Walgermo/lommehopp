import assert from 'node:assert/strict'
import test from 'node:test'
import { chromium } from 'playwright'
import { PNG } from 'pngjs'
import { createServer } from 'vite'

test('Krasj batches three rivals, fades overlaps and removes them on replay or exit', async (t) => {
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
      const page = await browser.newPage({ viewport: { width: 720, height: 420 } })
      t.after(() => page.close())
      const errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      page.on('console', (m) => {
        if (m.type() === 'error' || /THREE\.TSL|validation error/i.test(m.text())) errors.push(m.text())
      })
      await page.route('**/probe?*', (route) =>
        route.fulfill({ contentType: 'text/html', body: '<body style="margin:0"><canvas></canvas>' }),
      )
      await page.goto(server.resolvedUrls.local[0] + 'probe?vaer=sol&grafikk=ytelse&renderer=' + backend)
      const gpu = await page.evaluate(async () => {
        const { makeView } = await import('/src/krasj/view.js')
        const { freshRun, advance } = await import('/src/krasj/run.js')
        const { groundHeight, HZ } = await import('/src/krasj/physics.js')
        const view = await makeView(document.querySelector('canvas'))
        // The rivals' mould streams in on demand; the batch is built on the first frame after it has.
        await (await import('/src/jumper.js')).classicMouldReady()
        const run = freshRun()
        while (run.s < 9) advance(run, 1)
        const racers = [-3, 2, 4].map((x, i) => ({
          ...run,
          x,
          y: groundHeight(run.s, x),
          color: ['#1287d9', '#09bc88', '#a870f2'][i],
        }))
        const inactive = [
          { ...racers[0], done: true },
          { ...racers[1], dnf: true },
          { ...racers[2], s: run.s + 90 },
        ]
        const frames = { race: racers, overlap: [run], replay: racers, inactive }
        let draws
        view.renderer.setRenderObjectFunction(function (obj, ...args) {
          if (obj.material?.name === 'Krasj rival') draws++
          this.renderObject(obj, ...args)
        })
        window.draw = (name) => {
          draws = 0
          const phase = name === 'replay' ? 'replay' : 'run'
          view.draw(run, run.tick / HZ, phase, undefined, null, frames[name])
          return draws
        }
        window.draw('solo')
        return !!view.renderer.backend.isWebGPUBackend
      })
      if (backend === 'webgpu' && !gpu) return t.skip('No native WebGPU adapter')
      assert.equal(gpu, backend === 'webgpu')
      const draw = (name) => page.evaluate((value) => window.draw(value), name)
      assert.equal(await draw('solo'), 0)
      const base = PNG.sync.read(await page.screenshot()).data
      assert.equal(await draw('race'), 2)
      const race = PNG.sync.read(await page.screenshot()).data
      const pixels = [0, 0, 0]
      for (let i = 0; i < race.length; i += 4) {
        const x = (i / 4) % 720
        if (Math.abs(race[i] - base[i]) > 10) pixels[x < 360 ? 0 : x < 450 ? 1 : 2]++
      }
      assert.ok(
        pixels.every((count) => count > 60),
        'expected three separate riders, got ' + pixels,
      )
      for (const name of ['overlap', 'inactive', 'replay', 'solo']) assert.equal(await draw(name), 0)
      assert.deepEqual(errors, [])
    })
  }
})
