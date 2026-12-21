// node --test test/rush-terrain.browser.mjs
import assert from 'node:assert/strict'
import test from 'node:test'
import { chromium } from 'playwright'
import { createServer } from 'vite'

test('Rush dyes and independent ski grooves survive the moving snow patch', async (t) => {
  const server = await createServer({
    configFile: false,
    resolve: { preserveSymlinks: true },
    optimizeDeps: { noDiscovery: true },
    server: { host: '127.0.0.1', port: 0, hmr: false },
  })
  t.after(() => server.close())
  await server.listen()
  const browser = await chromium.launch({ channel: 'chrome' })
  t.after(() => browser.close())
  for (const backend of ['webgpu', 'webgl']) {
    await t.test(backend, async (t) => {
      const page = await browser.newPage()
      t.after(() => page.close())
      const errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      page.on('console', (m) => {
        if (m.type() === 'error' || /THREE\.TSL/.test(m.text())) errors.push(m.text())
      })
      await page.route('**/probe', (r) => r.fulfill({ contentType: 'text/html', body: '<canvas></canvas>' }))
      await page.goto(server.resolvedUrls.local[0] + 'probe')
      const result = await page.evaluate(async (backend) => {
        const T = await import('/node_modules/three/build/three.webgpu.js')
        const { createCourse } = await import('/src/rush/course.js')
        const { slopes } = await import('/src/rush/world.js')
        const renderer = new T.WebGPURenderer({ forceWebGL: backend === 'webgl' })
        const { calderaReady } = await import('/src/gpu/caldera.js')
        await Promise.all([renderer.init(), calderaReady('snow', 'plaster', 'wetrock')])
        if (backend === 'webgpu' && !renderer.backend.isWebGPUBackend) throw Error('Expected native WebGPU')
        const scene = new T.Scene()
        const course = createCourse(152)
        const terrain = slopes(scene, course, false, 1)
        const sun = new T.DirectionalLight(0xffefe0, 1.45)
        sun.position.set(-1, 1, 0.3)
        scene.add(new T.AmbientLight(0xddeeff, 1.5), sun)
        const target = new T.RenderTarget(384, 288)
        renderer.setRenderTarget(target)
        async function shot(x, s, span) {
          const camera = new T.OrthographicCamera(-span / 2, span / 2, span * 0.375, -span * 0.375, 0.1, 200)
          camera.position.set(x, course.height(x, s) + 50, -s)
          camera.up.set(0, 0, -1)
          camera.lookAt(x, course.height(x, s), -s)
          renderer.render(scene, camera)
          return renderer.readRenderTargetPixelsAsync(target, 0, 0, target.width, target.height)
        }
        async function count(x, s, span, match) {
          terrain.show(s, 0, x, [], 0)
          const pixels = await shot(x, s, span)
          let n = 0
          for (let i = 0; i < pixels.length; i += 4)
            if (match(pixels[i], pixels[i + 1], pixels[i + 2])) n++
          return n
        }
        const gate = course.sections[0]
        const fork = course.glades[0]
        const start = await count(0, 0, 18, (r, g, b) => r > g + 30 && r > b + 25)
        const arrows = await count(gate.x, gate.s - 6, 22, (r, g, b) => r > g + 15 && g > b + 10)
        const guides = await count(fork.x, fork.entry - 4, 30, (r, g, b) => g > r + 45 && b > r + 45 && b < g + 20)
        // A straight pair of ski grooves must darken the centre, stay isolated
        // per player and disappear on rewind without holes in the base terrain.
        terrain.show(34, 0, 0, [], 0)
        const base = await shot(0, 34, 5)
        for (let i = 0; i <= 30; i++) {
          const s = 32 + i / 7
          terrain.show(34, i / 60, 0, [{ id: 1, x: 0, s, y: course.height(0, s), yaw: 0, lean: 0, sink: 0.056 }], 0)
        }
        const track = await shot(0, 34, 5)
        terrain.show(34, 0.5, 0, [], 1)
        const split = await shot(0, 34, 5)
        terrain.show(34, 0, 0, [], 0)
        const reset = await shot(0, 34, 5)
        let cut = 0, leak = 0, blank = 0
        for (let i = 0; i < base.length; i += 4) {
          if (base[i] - track[i] > 16) cut++
          if (Math.abs(split[i] - base[i]) > 8 || Math.abs(reset[i] - base[i]) > 8) leak++
          if (track[i] + track[i + 1] + track[i + 2] < 10) blank++
        }
        terrain.dispose()
        target.dispose()
        renderer.dispose()
        return { start, arrows, guides, cut, leak, blank }
      }, backend)
      assert.deepEqual(errors, [])
      assert.ok(result.start > 500 && result.arrows > 5000 && result.guides > 100, JSON.stringify(result))
      assert.ok(result.cut > 1000, JSON.stringify(result))
      assert.equal(result.leak, 0)
      assert.equal(result.blank, 0)
    })
  }
})
