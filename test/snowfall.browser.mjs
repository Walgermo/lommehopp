// node --test test/snowfall.browser.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'

test('Snowfall obeys the gallery roof, seeks and reduced motion', async (t) => {
  const server = await createServer({
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { host: '127.0.0.1', port: 0, hmr: false },
  })
  t.after(() => server.close())
  await server.listen()
  const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] })
  t.after(() => browser.close())
  for (const backend of ['webgpu', 'webgl']) {
    await t.test(backend, async (t) => {
      const page = await browser.newPage({ reducedMotion: 'no-preference' })
      t.after(() => page.close())
      const errors = []
      page.on('pageerror', (error) => errors.push(error.message))
      page.on('console', (m) => {
        if (m.type() === 'error' || /AttributeNode|THREE.TSL/.test(m.text())) errors.push(m.text())
      })
      await page.route('**/probe', (route) =>
        route.fulfill({ contentType: 'text/html', body: '<canvas></canvas>' }),
      )
      await page.goto(server.resolvedUrls.local[0] + 'probe')
      const result = await page.evaluate(async (backend) => {
        const T = await import('/node_modules/three/build/three.webgpu.js')
        const { snowfall } = await import('/src/gi/snowfall.js')
        const { createCourse } = await import('/src/rush/course.js')
        const { raceForecast } = await import('/src/rush/forecast.js')
        const renderer = new T.WebGPURenderer({ forceWebGL: backend === 'webgl' })
        await renderer.init()
        if (backend === 'webgpu' && !renderer.backend.isWebGPUBackend) return null
        const scene = new T.Scene()
        const camera = new T.PerspectiveCamera(45, 1, 0.05, 4.8)
        const target = new T.RenderTarget(256, 256)
        const reduced = { matches: false }
        const course = createCourse(3)
        const forecast = raceForecast(course)
        const flakes = snowfall(scene, { ...forecast, reduced, tier: 1 })
        const { x, s } = forecast.roofs[0]
        const y = course.height(x, s) + 1.5
        async function sample(dx, t) {
          camera.position.set(x + dx, y, -s)
          flakes.update(t)
          renderer.setRenderTarget(target)
          renderer.render(scene, camera)
          renderer.setRenderTarget(null)
          return renderer.readRenderTargetPixelsAsync(target, 0, 0, 256, 256)
        }
        const count = (pixels) => pixels.reduce((n, byte, i) => n + (i % 4 === 0 && byte > 8), 0)
        const before = await sample(13, 1)
        const inside = await sample(0, 1)
        const after = await sample(13, 3)
        const rewind = await sample(13, 1)
        reduced.matches = true
        const off = await sample(13, 1)
        flakes.dispose()
        target.dispose()
        renderer.dispose()
        return {
          lit: count(before),
          inside: count(inside),
          off: count(off),
          changed: after.some((v, i) => before[i] !== v),
          replay: rewind.every((v, i) => before[i] === v),
        }
      }, backend)
      if (!result) return t.skip('No native WebGPU adapter')
      assert.deepEqual(errors, [])
      assert.ok(result.lit > 30 && result.changed && result.replay, JSON.stringify(result))
      assert.equal(result.inside, 0)
      assert.equal(result.off, 0)
    })
  }
})
