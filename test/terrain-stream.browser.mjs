// Regression for distant snow ridges appearing one whole strip at a time.
import assert from 'node:assert/strict'
import test from 'node:test'
import { chromium } from 'playwright'
import { createServer } from 'vite'

test('Frikjøring keeps the ridge continuous across strip boundaries', (t) => checkRidge(t, 'free'))
test('Hoppbakke keeps the ridge continuous just before takeoff', (t) => checkRidge(t, 'jump'))
test('Fjellside reveals the finish apron continuously through the trees', (t) => checkRidge(t, 'race'))

async function checkRidge(t, course) {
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
  const samples = await page.evaluate(async (course) => {
    const jump = course === 'jump'
    let seed = 34
    Math.random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
    const { makeScene } = await import('/src/scene.js')
    const { createDescent } = await import('/src/wild.js')
    const { startFree, stepFree } = await import('/src/freeride.js')
    const { createJump, stepJump } = await import('/src/jump.js')
    const { createRun, step, METRE } = await import('/src/physics.js')
    const { recordSnowFrame } = await import('/src/edge-spray.js')
    const canvas = document.querySelector('canvas')
    const mountain = course === 'free' ? createDescent(523131) : undefined
    const world = await makeScene(canvas, jump, mountain)
    await world.ready
    world.environment('sol', 'ytelse')
    world.settings.blur = false
    const { width, height } = canvas
    const buffer = new OffscreenCanvas(width, height).getContext('2d', {
      willReadFrequently: true,
    })
    const rider = jump ? createJump(0) : mountain ? startFree(0, mountain) : createRun(0)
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
    const crossings = {
      jump: [16.5, 26, 26.4, 47],
      free: [5, 5.4, 21, 26, 47, 68],
      race: [26, 236, 257, 278, 299],
    }[course]
    return crossings.map((s) => {
      while (rider.s < s && rider.status === 'running') {
        if (jump) stepJump(rider, 0)
        else if (mountain) stepFree(rider, 0, mountain)
        else step(rider, 0)
        frames.push(recordSnowFrame(rider, frames.at(-1), rider.tick / 60))
      }
      if (rider.s < s) throw Error('Could not reach ' + s)
      // Same tick, wind, light and pose. Move the chase rig 10 μm along the course.
      const delta = 5e-6 / METRE
      sample(s - delta)
      const a = sample(s - delta)
      const b = sample(s + delta)
      const c = sample(s - delta)
      // Compare the sky with the hillside, or the snow with the fjord.
      const red = (x, y) => a[4 * (y * width + x)]
      const contrast = {
        jump: red(780, 56) - red(780, 200),
        free: red(560, 460) - red(560, 200),
        race: red(310, 45) - red(310, 375),
      }[course]
      return { s, forward: changes(a, b), backward: changes(b, c), contrast }
    })
  }, course)
  assert.deepEqual(errors, [])
  t.diagnostic(JSON.stringify(samples))
  assert.ok(samples.find(({ s }) => s === 26).contrast > 30)
  for (const { forward, backward } of samples) {
    assert.ok(forward < 0.002 && backward < 0.002)
  }
}
