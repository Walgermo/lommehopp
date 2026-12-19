// node --test test/rush-particles.browser.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'

test('Fjordrush renders soft mist and responsive glade lights on both backends', async (t) => {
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
      await page.route('**/probe', (route) => route.fulfill({ contentType: 'text/html', body: '<canvas></canvas>' }))
      await page.goto(server.resolvedUrls.local[0] + 'probe')
      const result = await page.evaluate(async (backend) => {
        const T = await import('/node_modules/three/build/three.webgpu.js')
        const { snowCloud } = await import('/src/rush/riders-snow.js')
        const { gladeProps } = await import('/src/rush/glade-props.js')
        const renderer = new T.WebGPURenderer({ forceWebGL: backend === 'webgl', antialias: false })
        await renderer.init()
        if (backend === 'webgpu' && !renderer.backend.isWebGPUBackend) return null
        const scene = new T.Scene()
        const camera = new T.PerspectiveCamera(55, 1, 0.05, 130)
        const target = new T.RenderTarget(256, 256)
        async function sample() {
          renderer.setRenderTarget(target)
          renderer.render(scene, camera)
          renderer.setRenderTarget(null)
          const pixels = await renderer.readRenderTargetPixelsAsync(target, 0, 0, 256, 256)
          let lit = 0
          for (let i = 0; i < pixels.length; i += 4) if (pixels[i] > 6) lit++
          return { lit, center: pixels[4 * (128 * 256 + 128)], rim: pixels[4 * (128 * 256 + 138)] }
        }
        // A projected 30 px disc at depth 4 should fade well before the corners.
        const mist = snowCloud(1, 0.93, 0.38)
        mist.geometry.attributes.particleCenter.setXYZ(0, 0, 0, -4)
        mist.geometry.instanceCount = 1
        mist.visible = true
        scene.add(mist)
        const flake = await sample()
        scene.remove(mist)
        mist.geometry.dispose()
        mist.material.dispose()

        const course = {
          height: () => 0,
          seed: 308,
          glades: [{ x: 0, start: 80, entry: 100, s: 100, exit: 140, halfWidth: 4 }],
        }
        const noop = () => {}
        const update = gladeProps(scene, course, noop, false, () => noop, noop)
        camera.position.set(0, 2, -90)
        camera.lookAt(0, 3, -100)
        update(100, 2, [])
        const idle = await sample()
        update(100, 2, [{ x: 0, s: 97.2, v: 20 }])
        const pulse = await sample()
        target.dispose()
        renderer.dispose()
        return { flake, idle, pulse }
      }, backend)
      if (!result) return t.skip('No native WebGPU adapter')
      assert.deepEqual(errors, [])
      const { flake, idle, pulse } = result
      assert.ok(flake.lit > 250 && flake.lit < 750, JSON.stringify(result))
      assert.ok(flake.center > flake.rim && flake.rim > 0, JSON.stringify(result))
      assert.ok(idle.lit > 500 && pulse.lit > idle.lit * 1.2, JSON.stringify(result))
    })
  }
})
