// A translucent orange sheet spans blue sky and opaque ground. A closer
// green strip should hide it on both sides of the horizon.
import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { PNG } from 'pngjs'
import { createServer } from 'vite'

test('The lens keeps sky transparency, blur, low edge spray and headlamp occlusion', async (t) => {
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
      const page = await browser.newPage({ viewport: { width: 320, height: 180 } })
      t.after(() => page.close())
      const errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      page.on('console', (m) => {
        if (m.type() === 'error' || /THREE\.TSL|validation error/i.test(m.text())) errors.push(m.text())
      })
      await page.route('**/probe', (r) =>
        r.fulfill({ contentType: 'text/html', body: '<body style="margin:0"><canvas></canvas>' }),
      )
      await page.goto(server.resolvedUrls.local[0] + 'probe')
      const gpu = await page.evaluate(async (backend) => {
        const T = await import('/node_modules/three/build/three.webgpu.js')
        const { makeLens } = await import('/src/lens.js')
        const renderer = new T.WebGPURenderer({
          canvas: document.querySelector('canvas'),
          forceWebGL: backend === 'webgl',
        })
        await renderer.init()
        renderer.setSize(320, 180)
        renderer.setClearColor(0xff00ff, 0.5)
        const lens = makeLens(renderer, false, { height: () => -50 })
        const scene = new T.Scene()
        const camera = new T.PerspectiveCamera(58, 16 / 9, 0.08, 5700)
        function plane(color, z, y, width, height, opacity = 1) {
          const material = new T.MeshBasicMaterial({
            color,
            opacity,
            transparent: opacity < 1,
            depthWrite: opacity === 1,
          })
          const mesh = new T.Mesh(new T.PlaneGeometry(width, height), material)
          mesh.position.set(0, y, z)
          scene.add(mesh)
          return mesh
        }
        const dome = plane(0x1b528b, -20, 0, 64, 32)
        dome.name = 'skyDomeAtmosphereMesh'
        dome.material.name = 'skyDomeAtmosphere'
        dome.material.depthWrite = false
        const ground = plane(0x315069, -10, -6, 32, 12)
        const sheet = plane(0xff6017, -6, 0, 3.6, 3.6, 0.75)
        const strip = plane(0x118a20, -3, 0, 0.4, 3)
        const lamp = new T.SpotLight()
        lamp.visible = false
        const sun = new T.DirectionalLight()
        const sky = {
          daylight: { value: sun.position },
          solar: { value: sun.position },
          night: { value: 0 },
          weather: { value: new T.Vector3() },
        }
        window.drawCard = (i, spray = {}) => {
          const time = i / 60
          camera.position.x = i === 2 ? 0.07 : 0
          lens(scene, camera, new T.Vector3(0, 0, -5), time, i === 2 ? 1 : 0, {
            tier: i === 0 ? 0 : 1,
            clock: time,
            windTime: time,
            macro: i === 2 ? 0.3 : 0,
            splash: 0,
            ...spray,
            sky,
            lamp,
            sun,
          })
          return [renderer.getClearColor(new T.Color()).getHex(), renderer.getClearAlpha()]
        }
        // Unlit materials. Only the volumetric pass can move this beam.
        window.drawLamp = (mode) => {
          const side = mode.startsWith('side')
          sheet.visible = false
          strip.visible = mode === 'side-blocked'
          strip.position.set(-0.5, 0, -3.6)
          strip.scale.x = 1.875
          sky.night.value = 1
          lamp.visible = true
          lamp.intensity = 100
          lamp.position.set(side ? -2 : 0, 0, -2)
          lamp.target.position.set(side ? 2 : mode === 'away' ? 20 : 0, 0, -6)
          window.drawCard(1)
        }
        window.drawExposure = (bright) => {
          sheet.visible = strip.visible = lamp.visible = false
          sky.night.value = 0
          dome.material.color.setHex(bright ? 0xffffff : 0x181818)
          ground.material.color.setHex(0xb0b0b0)
          window.drawCard(1)
        }
        return !!renderer.backend.isWebGPUBackend
      }, backend)
      assert.equal(gpu, backend === 'webgpu')
      for (const [i, mode] of ['direct', 'film', 'blur'].entries()) {
        assert.deepEqual(await page.evaluate((i) => window.drawCard(i), i), [0xff00ff, 0.5])
        const { data, width } = PNG.sync.read(await page.screenshot())
        function rgb(x, y) {
          const offset = 4 * (y * width + x)
          return data.subarray(offset, offset + 3)
        }
        for (const y of [65, 115]) {
          const [r, g, b] = rgb(130, y)
          assert.ok(r > g + 70 && r > b + 70, `${mode} lost the sheet at y=${y}`)
          const [red, green] = rgb(160, y)
          assert.ok(green > red + 60, `${mode} lost the occluder at y=${y}`)
        }
        const [red, , blue] = rgb(55, 65)
        assert.ok(blue > red + 70, `${mode} lost the sky`)
      }
      // Seek directly to 50 ms after a right carve. Only the bottom left
      // should have a fan of snow, with the sky and opposite edge clear.
      await page.evaluate(() => window.drawCard(1))
      const clean = PNG.sync.read(await page.screenshot())
      await page.evaluate(async () => {
        const { recordSnowFrame } = await import('/src/edge-spray.js')
        const frames = []
        for (let tick = 1; tick <= 8; tick++) {
          const rider = { tick, lean: tick === 1 ? 0 : 0.96, v: 24, air: 0, load: 1, hard: 0 }
          frames.push(recordSnowFrame(rider, frames.at(-1)))
        }
        window.drawCard(1, { sprayRider: frames.at(-1), sprayFrames: frames, firstPerson: true })
      })
      const sprayed = PNG.sync.read(await page.screenshot())
      let changed = 0
      for (let i = 0; i < sprayed.width * sprayed.height; i++) {
        if (sprayed.data[4 * i] - clean.data[4 * i] <= 12) continue
        assert.ok(i / sprayed.width >= sprayed.height / 2 && i % sprayed.width < sprayed.width / 4)
        changed++
      }
      assert.ok(changed > 500, 'a seek should preserve the snow fan')
      // The strip lies left of centre. Sample to its right so darkening
      // requires beam occlusion rather than just seeing the strip itself.
      async function beam(mode) {
        await page.evaluate((m) => window.drawLamp(m), mode)
        const { data, width } = PNG.sync.read(await page.screenshot())
        let sum = 0
        for (let y = 78; y < 86; y++)
          for (let x = 167; x < 180; x++) sum += data[4 * (y * width + x)]
        return sum / (8 * 13)
      }
      assert.ok((await beam('ahead')) > (await beam('away')) + 30, 'beam must follow lamp')
      assert.ok((await beam('side')) > (await beam('side-blocked')) + 3, 'blocker should dim mist')
      // Only the separate sky texture changes. A foreground-only meter
      // treats it as transparent black and leaves both snow samples equal.
      async function snow(bright) {
        await page.evaluate((bright) => window.drawExposure(bright), bright)
        const { data, width } = PNG.sync.read(await page.screenshot())
        return data[(135 * width + 160) * 4]
      }
      const shade = await snow(false)
      const sun = await snow(true)
      assert.ok(shade > sun + 5, 'sky brightness should affect the exposure of the opaque ground')
      assert.deepEqual(errors, [])
    })
  }
})
