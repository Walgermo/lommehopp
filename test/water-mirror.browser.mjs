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
              // Synthetic baked bank. The first row stores range in
              // sixteenths. Leave coverage zero during the mirror controls.
              const data = new Uint8Array(4 * 64 * 64)
              const map = new T.DataTexture(data, 64, 64)
              map.needsUpdate = true
              marker.material.mirrored = map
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
              function setBank(range, coverage) {
                for (let i = 0; i < data.length; i += 4) {
                  if (i < 64 * 4) data.set([range >> 4, (range * 16) & 255, 0, 0], i)
                  else data.set([128, 128, 0, coverage], i)
                }
                map.needsUpdate = true
              }
              const { createIce } = await import('/src/rush/ice.js')
              const shelf = new T.Scene()
              shelf.add(new T.AmbientLight(0xffffff, 0.4))
              createIce(shelf, { length: 1050, iceY: 0.19, iceEdge: () => 1075 }, water.reflectBank)
              window.bankFromIce = ([x, height, coverage]) => {
                setBank(600, coverage)
                camera.position.set(x, 0.19 + height, -1040)
                camera.lookAt(0, 0.19, -1060)
                renderer.render(shelf, camera)
              }
              window.bankFromSea = ([range, coverage, x]) => {
                setBank(range, coverage)
                camera.position.set(x, 20, -1070)
                camera.lookAt(0, 0, -1280)
                water.update([], 0.2, renderer, camera)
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
                sky: {
                  uniforms: {
                    solar: { value: new T.Vector3(0, 1, 0) },
                    night: { value: 0 },
                    weather: { value: new T.Vector3() },
                  },
                },
              })
              water.reset()
              water.update({ x: 0, s: 0, tick: 0, phase: 'snow' }, 0.2)
              const screen = new T.Mesh(
                new T.BoxGeometry(10, 2.5, 0.1),
                new T.MeshBasicMaterial({ color: 0x001000 }),
              )
              screen.position.set(0, 1.25, -113.5)
              screen.visible = false
              scene.add(screen)
              let time = 0.2
              window.pondSki = (y) => {
                // Cross a flat patch with the rider's draw order. Entry is
                // 66 units away, so no travelling wave can reach the marker.
                screen.visible = false
                marker.name = 'pondRider'
                marker.renderOrder = 2
                marker.scale.set(2 / 5, 0.04 / 6, 2 / 4)
                marker.position.set(0, y, -120)
                camera.position.set(0, 5, -118)
                camera.lookAt(0, 0, -120)
                time += 0.1
                water.update({ x: 0, s: 54, tick: 1, phase: 'water', entryAt: 1 }, time)
                water.drawPicture(renderer)
              }
              window.flatPond = ([x, y, active, barrier, dt = 0.1]) => {
                camera.position.set(x, y, -90)
                camera.lookAt(0, 0, -120)
                marker.position.set(0, 2.4, -120)
                marker.scale.set(7 / 5, 2 / 6, 0.1 / 4)
                screen.visible = barrier !== undefined
                screen.position.x = barrier ?? 0
                // The ski enters at s=54. This patch of water is still flat.
                time += dt
                water.update({ x: 0, s: 54, tick: 1, phase: active ? 'water' : 'snow', entryAt: +active }, time)
                water.drawPicture(renderer)
                const p = new T.Vector3(0, -2.4, -120).project(camera)
                return [Math.round(480 * (1 + p.x)), Math.round(270 * (1 - p.y))]
              }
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
        if (mode === 'pond') {
          const reflection = async (...args) => {
            const [u, v] = await page.evaluate((args) => window.flatPond(args), args)
            const { data } = PNG.sync.read(await page.screenshot())
            const red = []
            for (let y = v - 10; y <= v + 10; y++) {
              for (let x = u - 42; x <= u + 42; x++) red.push(data[4 * (y * width + x)])
            }
            return red
          }
          const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length
          const error = (a, b) => mean(a.map((x, i) => Math.abs(x - b[i])))
          for (const [x, y] of [[-4, 1.8], [0, 3.16], [4, 4.6]]) {
            const still = await reflection(x, y, false)
            const active = await reflection(x, y, true)
            const blocked = await reflection(x, y, true, 0)
            t.diagnostic(JSON.stringify({ x, y, error: error(still, active), blocked: mean(blocked) }))
            assert.ok(mean(still) > 120 && mean(blocked) < 10, 'reflection fails visibility')
            assert.ok(error(still, active) < 1, 'distant contact changed flat water')
          }
          // The screen ends at x=0. Cross that edge by 10 µm at 8 cm/unit.
          const e = 0.0000625
          for (const sign of [-1, 1]) {
            const left = await reflection(-sign * e, 3.16, true, -5)
            const right = await reflection(sign * e, 3.16, true, -5)
            assert.ok(error(left, right) < 1, 'occlusion edge flashed')
            // A translating camera must not drag the foreground reflection
            // during the 46 ms reuse period. Check against a fresh draw.
            const moved = await reflection(sign * 0.5, 3.16, true, -5, 1 / 60)
            const fresh = await reflection(sign * 0.5, 3.16, true, -5)
            assert.ok(error(moved, fresh) < 1, 'stale occluder in the chase')
          }
          // The red ski stays solid above the surface and passes behind
          // the sheet as soon as it dips, even before the splash phase.
          const visible = []
          for (const y of [0.12, -0.12, 0.12]) {
            await page.evaluate((y) => window.pondSki(y), y)
            const { data } = PNG.sync.read(await page.screenshot())
            let count = 0
            for (let v = 240; v < 300; v++) {
              for (let u = 450; u < 510; u++) {
                const i = 4 * (v * width + u)
                if (data[i] > data[i + 1] + 100 && data[i] > data[i + 2] + 100) count++
              }
            }
            visible.push(count)
          }
          assert.deepEqual(visible, [3600, 0, 3600])
          assert.deepEqual(errors, [])
        }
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
          // The same reflected rock loses contrast with distance. Open sky
          // must ignore the bank range. Cross the central ray both ways.
          const bank = async (range, alpha, x) => {
            await page.evaluate((args) => window.bankFromSea(args), [range, alpha, x])
            const { data } = PNG.sync.read(await page.screenshot())
            let sum = 0
            for (let x = 440; x < 520; x++) sum += data[4 * (270 * width + x)]
            return sum / 80
          }
          const e = 0.0000625
          const near = await bank(600, 255, -e)
          const far = await bank(3100, 255, e)
          const back = await bank(3100, 255, -e)
          const open = await bank(600, 0, -e)
          const sky = await bank(3100, 0, e)
          t.diagnostic(JSON.stringify({ near, far, back, open, sky }))
          assert.ok(far > near + 10, 'missing air between the water and the distant bank')
          assert.ok(Math.abs(back - far) < 1, 'reflection flashed across the central ray')
          assert.ok(Math.abs(open - sky) < 1, 'bank haze leaked onto the sky')

          // Keep the same patch of ice under the centre ray. Only change
          // terrain coverage in the chart, then raise or submerge the eye.
          const ice = async (x, height, coverage) => {
            await page.evaluate((args) => window.bankFromIce(args), [x, height, coverage])
            const { data } = PNG.sync.read(await page.screenshot())
            let sum = 0
            for (let i = 440; i < 520; i++) sum += data[4 * (270 * width + i)]
            return sum / 80
          }
          const gain = async (x, h) => (await ice(x, h, 0)) - (await ice(x, h, 255))
          const grazing = await gain(-e, 2)
          const crossed = await gain(e, 2)
          const steep = await gain(0, 14)
          const underside = await gain(0, -2)
          t.diagnostic(JSON.stringify({ grazing, crossed, steep, underside }))
          assert.ok(grazing > 20 && grazing > 3 * Math.abs(steep), 'ice must reflect the bank most at grazing angles')
          assert.ok(Math.abs(grazing - crossed) < 1, 'ice reflection jumped across the centre ray')
          assert.ok(Math.abs(underside) < 1, 'air-side reflection leaked onto the underside')
          assert.deepEqual(errors, [])
        }
      }
    })
  }
})
