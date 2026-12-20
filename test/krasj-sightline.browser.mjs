import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { PNG } from 'pngjs'
import { createServer } from 'vite'

test('Moving fragments clear the tumbling toy and preserve solid targets and mutual order', async (t) => {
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
      const page = await browser.newPage({ viewport: { width: 240, height: 240 } })
      t.after(() => page.close())
      const errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      page.on('console', (m) => {
        if (m.type() === 'error' || /THREE\.TSL|validation error/i.test(m.text())) errors.push(m.text())
      })
      await page.route('**/probe', (r) =>
        r.fulfill({
          contentType: 'text/html',
          body: '<body style="margin:0"><canvas></canvas></body>',
        }),
      )
      await page.goto(server.resolvedUrls.local[0] + 'probe')
      const gpu = await page.evaluate(async (backend) => {
        const T = await import('/node_modules/three/build/three.webgpu.js')

        const { sightline } = await import('/src/krasj/sightline.js')
        const renderer = new T.WebGPURenderer({
          canvas: document.querySelector('canvas'),
          forceWebGL: backend === 'webgl',
        })
        await renderer.init()
        renderer.setSize(240, 240)
        const scene = new T.Scene()
        const camera = new T.PerspectiveCamera(90, 1, 0.08, 5700)
        camera.position.z = 6
        const sight = sightline()
        const toy = new T.Group()
        scene.add(toy)
        function panel(parent, color, w, h, x, y, z, loose = false) {
          const mat = new T.MeshBasicNodeMaterial({ color })
          if (loose) mat.depthNode = sight.depthNode
          const mesh = new T.Mesh(new T.PlaneGeometry(w, h), mat)
          mesh.position.set(x, y, z)
          parent.add(mesh)
        }
        panel(toy, 0xff0000, 0.36, 1.4, 0, 0.7, 0)
        panel(toy, 0xff0000, 2.6, 0.14, 0, 0, 0)
        // Two fragments cover the whole view. The blue one is nearer.
        panel(scene, 0x0000ff, 14, 14, 0, 0, 3, true)
        panel(scene, 0xff00ff, 14, 14, 0, 0, 2, true)
        panel(scene, 0x00ff00, 0.13, 0.13, 0, 0.85, 0.9)
        window.draw = (angle) => {
          toy.rotation.z = angle
          sight.update(camera, toy, new T.Vector3(0, 1.4, 0), new T.Vector3(), [
            new T.Vector3(-1.3, 0, 0), new T.Vector3(1.3, 0, 0),
          ])
          renderer.render(scene, camera)
        }
        return !!renderer.backend.isWebGPUBackend
      }, backend)
      assert.equal(gpu, backend === 'webgpu')
      for (const angle of [0, Math.PI / 2]) {
        await page.evaluate((a) => window.draw(a), angle)
        const { data } = PNG.sync.read(await page.screenshot())
        function pixel(x, y) {
          return data.readUInt32BE(4 * ((120 - y) * 240 + 120 + x)) >>> 8
        }
        assert.equal(pixel(0, 0), 0xff0000, 'binding')
        assert.equal(pixel(-7, 6), 0x0000ff, 'two overlapping fragments retain depth order')
        if (!angle) {
          assert.equal(pixel(22, 0), 0xff0000, 'tip')
          assert.equal(pixel(-22, 0), 0xff0000, 'tail')
          assert.equal(pixel(0, 20), 0x00ff00, 'unbroken target remains visible')
          assert.equal(pixel(0, 26), 0xff0000, 'helmet')
        } else {
          assert.equal(pixel(0, -22), 0xff0000, 'rotated ski')
          assert.equal(pixel(22, 0), 0x0000ff, 'old tip leaves no cutout')
          assert.equal(pixel(-26, 0), 0xff0000, 'rotated helmet')
        }
      }
      assert.deepEqual(errors, [])
    })
  }
})
