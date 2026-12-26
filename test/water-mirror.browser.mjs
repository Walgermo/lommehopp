// Run separately with node --test test/water-mirror.browser.mjs.
import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { PNG } from 'pngjs'
import { createServer } from 'vite'

test('pond and Rush project the bank reflection below its source on both backends', async (t) => {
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
      const page = await browser.newPage({
        viewport: { width: 960, height: 540 },
      })
      t.after(() => page.close())
      const errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      page.on('console', (m) => {
        if (m.type() === 'error' || /THREE\.TSL/.test(m.text())) errors.push(m.text())
      })
      await page.route('**/probe', (r) =>
        r.fulfill({
          contentType: 'text/html',
          body: '<body style="margin:0"><canvas></canvas></body>',
        }),
      )
      for (const mode of ['pond', 'rush']) {
        await page.goto(server.resolvedUrls.local[0] + 'probe')
        const native = await page.evaluate(
          async ({ backend, mode }) => {
            const T = await import('/node_modules/three/build/three.webgpu.js')
            const renderer = new T.WebGPURenderer({
              canvas: document.querySelector('canvas'),
              forceWebGL: backend === 'webgl',
            })
            await renderer.init()
            renderer.setSize(960, 540)
            const scene = new T.Scene()
            const camera = new T.PerspectiveCamera(56, 16 / 9, 0.08, 6600)
            const z = mode === 'rush' ? -1060 : -120
            camera.position.set(0, 2, z - 20)
            camera.lookAt(0, 0, z)
            const marker = new T.Mesh(
              new T.BoxGeometry(5, 6, 4),
              new T.MeshBasicMaterial({ color: 0xff0000 }),
            )
            marker.position.set(-2, 4, z)
            scene.add(marker)
            if (mode === 'rush') {
              const { createWater } = await import('/src/rush/water.js')
              const course = { length: 1050, iceEdge: () => 1051 }
              scene.fog = new T.FogExp2(0xc1d3e8, 0.00146)
              const water = createWater(scene, course, new T.Vector3(-0.84, 0.48, -0.62).normalize())
              water.update([], 0.2, renderer, camera)
              const { markSkyDome } = await import('/src/gpu/atmosphere-pass.js')
              const dome = markSkyDome(
                new T.Mesh(
                  new T.SphereGeometry(2000, 24, 12),
                  new T.MeshBasicMaterial({ side: T.BackSide, depthTest: false, depthWrite: false, fog: false }),
                ),
              )
              scene.add(dome)
              window.rushSky = ([x, y, colour]) => {
                camera.position.set(x, y, z - 20)
                camera.lookAt(0, 0, z)
                dome.material.color.setHex(colour)
                water.update([], 0.2, renderer, camera)
                if (dome.material.depthTest || dome.material.side !== T.BackSide) throw Error('sky state leaked')
                renderer.render(scene, camera)
              }
              window.seaFromStart = () => {
                camera.position.set(0, 394, 0)
                camera.lookAt(0, 0, -1700)
                water.update([], 0.4, renderer, camera)
                renderer.render(scene, camera)
              }
            } else {
              const { createWater } = await import('/src/pond/water.js')
              const { calderaReady } = await import('/src/gpu/caldera.js')
              await calderaReady('pebbles')
              const water = createWater(scene, {
                renderer,
                camera,
                sun: new T.DirectionalLight(),
              })
              water.reset()
              water.update({ x: 0, s: 0, tick: 0, phase: 'snow' }, 0.2)
            }
            renderer.render(scene, camera)
            return !!renderer.backend.isWebGPUBackend
          },
          { backend, mode },
        )
        assert.equal(native, backend === 'webgpu')
        const { width, data } = PNG.sync.read(await page.screenshot())
        // The red box ends above row 260. Only its reflection can reach this strip.
        let red = 0
        for (let i = 320 * width * 4; i < data.length; i += 4) {
          if (data[i] > data[i + 1] + 25 && data[i] > data[i + 2] + 25) red++
        }
        assert.deepEqual(errors, [])
        assert.ok(red > 2000, mode + ' missing reflection, red pixels = ' + red)
        if (mode === 'rush') {
          // Only the mirror can see this dome. Freeze waves and switch the
          // sky from black to blue. The red box must block that change.
          for (const [x, y] of [[-3, 2], [0, 3], [3, 5]]) {
            const sample = async (colour) => {
              await page.evaluate((args) => window.rushSky(args), [x, y, colour])
              return PNG.sync.read(await page.screenshot()).data
            }
            const dark = await sample(0)
            const blue = await sample(0x0000ff)
            let open = 0
            let marker = 0
            let blocked = 0
            for (let i = 320 * width * 4; i < dark.length; i += 4) {
              const gain = blue[i + 2] - dark[i + 2]
              if (gain > 20) open++
              if (dark[i] > dark[i + 1] + 25) {
                marker++
                if (Math.abs(gain) <= 1) blocked++
              }
            }
            t.diagnostic(JSON.stringify({ x, y, open, marker, blocked }))
            assert.ok(open > 10000, 'sky missing from open water')
            assert.ok(marker > 1000 && blocked > 0.95 * marker, 'sky leaking through the reflected box')
          }
          await page.evaluate(() => window.seaFromStart())
          // At 1.7 km the course fog alone would leave under 1% contrast.
          // Check one scanline to exclude the vertical distance gradient.
          const sea = PNG.sync.read(await page.screenshot())
          const green = []
          for (let x = 240; x < 720; x++) green.push(sea.data[(270 * width + x) * 4 + 1])
          assert.ok(Math.max(...green) - Math.min(...green) >= 6, 'wind lanes lost in fog')
          assert.deepEqual(errors, [])
        }
      }
    })
  }
})
