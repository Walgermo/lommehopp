// Regression for the sudden ridge across the fjord in Frikjøring.
import assert from 'node:assert/strict'
import test from 'node:test'
import { chromium } from 'playwright'
import { createServer } from 'vite'

test('The mountain silhouette stays continuous across new and former strip boundaries', async (t) => {
  const server = await createServer({
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { host: '127.0.0.1', port: 0, hmr: false },
  })
  t.after(() => server.close())
  await server.listen()
  const browser = await chromium.launch({ channel: 'chrome' })
  t.after(() => browser.close())
  const page = await browser.newPage({
    viewport: { width: 1024, height: 600 },
  })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('**/probe?*', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<canvas></canvas>' }),
  )
  await page.goto(server.resolvedUrls.local[0] + 'probe?renderer=webgl&grafikk=ytelse')
  const samples = await page.evaluate(async () => {
    let seed = 34
    Math.random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
    const { makeScene } = await import('/src/scene.js')
    const { createDescent } = await import('/src/wild.js')
    const { startFree, stepFree } = await import('/src/freeride.js')
    const { METRE } = await import('/src/physics.js')
    const { recordSnowFrame } = await import('/src/edge-spray.js')
    const canvas = document.querySelector('canvas')
    const mountain = createDescent(523131)
    const world = await makeScene(canvas, false, mountain)
    await world.ready
    world.environment('sol', 'ytelse')
    world.settings.blur = false
    const { width, height } = canvas
    const buffer = new OffscreenCanvas(width, height).getContext('2d', {
      willReadFrequently: true,
    })
    const rider = startFree(0, mountain)
    const frames = []
    function sample(s) {
      const state = world.frame({ ...rider, s }, 'run', rider.tick / 60)
      state.frames = frames
      world.renderer.updateFrame()
      world.draw(state)
      buffer.drawImage(canvas, 0, 0)
      return buffer.getImageData(0, 0, width, height).data
    }
    const changes = (a, b) => {
      let n = 0
      for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) > 12) n++
      return n / (width * height)
    }
    return [5, 5.4, 21, 26, 47, 68].map((s) => {
      while (rider.s < s && rider.status === 'running') {
        stepFree(rider, 0, mountain)
        frames.push(recordSnowFrame(rider, frames.at(-1), rider.tick / 60))
      }
      if (rider.s < s) throw Error('Could not reach ' + s)
      // Same tick, wind, light and pose. Move the chase rig 10 μm along the course.
      const delta = 5e-6 / METRE
      sample(s - delta)
      const a = sample(s - delta)
      const b = sample(s + delta)
      const c = sample(s - delta)
      // Guard against a blank frame or a missing mountain. The water
      // should stay darker than the snow on the near slope.
      const red = (y) => a[4 * (y * width + 560)]
      return { s, forward: changes(a, b), backward: changes(b, c), contrast: red(460) - red(200) }
    })
  })
  assert.deepEqual(errors, [])
  t.diagnostic(JSON.stringify(samples))
  assert.ok(samples.find(({ s }) => s === 26).contrast > 30)
  for (const { forward, backward } of samples) {
    assert.ok(forward < 0.002 && backward < 0.002)
  }
})
