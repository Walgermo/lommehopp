// A fixed receiver isolates HRC from the moving skier, shadows and changing sky.
import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { PNG } from 'pngjs'
import { createServer } from 'vite'

test('Café spill reverses, preserves suit reflections, and course light fades off the snow', async (t) => {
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
      const page = await browser.newPage({ viewport: { width: 512, height: 320 } })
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

        const { illumination } = await import('/src/krasj/illumination.js')
        const { panes } = await import('/src/krasj/light-field.js')
        const renderer = new T.WebGPURenderer({
          canvas: document.querySelector('canvas'),
          forceWebGL: backend === 'webgl',
        })
        await renderer.init()
        renderer.setSize(512, 320)
        const scene = new T.Scene()
        const lamp = await illumination('natt')
        const material = new T.MeshBasicNodeMaterial()
        material.colorNode = lamp.glow
        const ground = new T.Mesh(new T.PlaneGeometry(16, 10).rotateX(-Math.PI / 2), material)
        ground.position.set(18, -32, -87)
        scene.add(ground)
        const camera = new T.OrthographicCamera(-8, 8, 5, -5, 0.1, 100)
        camera.position.set(18, 0, -87)
        camera.up.set(0, 0, -1)
        camera.lookAt(ground.position)
        const pane = panes.find((p) => p.x === 18 && p.s === 92)
        window.showPane = (broken) => {
          lamp.update({ broken: { [pane.id]: broken } })
          renderer.render(scene, camera)
        }
        const { vec3 } = await import('/node_modules/three/build/three.tsl.js')
        const { courseLighting } = await import('/src/gi/course-light.js')
        const course = courseLighting(scene, { sources: [[18, 87]], height: () => -32 })
        const snow = new T.MeshStandardNodeMaterial()
        course.apply(snow)
        const suit = new T.MeshStandardNodeMaterial()
        suit.colorNode = vec3(1)
        suit.emissiveNode = vec3(0, 0, 0.4)
        lamp.suit(suit)
        const composed = suit.emissiveNode
        lamp.suit(suit)
        if (composed !== suit.emissiveNode) throw new Error('Repeated wardrobe selection stacked light')
        window.receiver = (kind) => {
          ground.material = kind === 'suit' ? suit : snow
          ground.position.y = kind === 'airborne' ? -26 : -32
          const normal = ground.geometry.attributes.normal
          for (let i = 0; i < normal.count; i++) normal.setXYZ(i, 0, kind === 'down' ? -1 : 1, 0)
          normal.needsUpdate = true
          renderer.render(scene, camera)
        }
        return !!renderer.backend.isWebGPUBackend
      }, backend)
      assert.equal(gpu, backend === 'webgpu')
      const shot = async (open) => {
        await page.evaluate((v) => window.showPane(v), open)
        return PNG.sync.read(await page.screenshot()).data
      }
      const closed = await shot(false),
        lit = await shot(true)
      assert.ok(closed.equals(await shot(false)))
      const diff = (x, y) => lit[(y * 512 + x) * 4] - closed[(y * 512 + x) * 4]
      assert.ok(diff(256, 64) > 35, 'central spill')
      assert.ok(Math.abs(diff(45, 64)) < 4, 'no glow through a different pane')
      const centre = async (kind) => {
        await page.evaluate((v) => window.receiver(v), kind)
        const { data } = PNG.sync.read(
          await page.screenshot({ clip: { x: 256, y: 160, width: 1, height: 1 } }),
        )
        return data
      }
      const [r, , b] = await centre('suit')
      assert.ok(r > 20 && b > 150, 'both warm café light and the original blue sky response remain')
      const [up] = await centre('snow')
      const [down] = await centre('down')
      const [air] = await centre('airborne')
      assert.ok(up > 60 && down < 0.6 * up && air < 5, 'light fades with tilt and clearance')
      assert.deepEqual(errors, [])
    })
  }
})
