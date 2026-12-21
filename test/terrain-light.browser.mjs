// Run separately from the CPU suite with node --test test/terrain-light.browser.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'

test('Course paint follows distance and camera roll preserves fixed terrain lighting', async (t) => {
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
      const page = await browser.newPage()
      t.after(() => page.close())
      const errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text())
      })
      await page.route('**/probe', (r) => r.fulfill({ contentType: 'text/html', body: '<canvas></canvas>' }))
      await page.goto(server.resolvedUrls.local[0] + 'probe')
      const result = await page.evaluate(async (backend) => {
        const T = await import('/node_modules/three/build/three.webgpu.js')
        const { uniform } = await import('/node_modules/three/build/three.tsl.js')
        const { piste } = await import('/src/alpine.js')
        const downhill = await import('/src/physics.js')
        const { jumpField, EDGE } = await import('/src/jump.js')
        const { rockSnow } = await import('/src/rock-snow.js')
        const { forestKit } = await import('/src/forest.js')
        const { makeIceMaterial } = await import('/src/rush/ice-material.js')
        const renderer = new T.WebGPURenderer({ forceWebGL: backend === 'webgl' })
        const { calderaReady } = await import('/src/gpu/caldera.js')
        await Promise.all([renderer.init(), calderaReady('snow', 'basalt', 'plaster')])
        const width = 512,
          height = 160
        const target = new T.RenderTarget(width, height)
        renderer.setRenderTarget(target)
        const light = new T.Vector3(0.2, 0.8, -0.6).normalize()
        const sky = {
          daylight: uniform(light),
          night: uniform(0),
          quality: uniform(1),
          bounceTint: uniform(new T.Vector3(0.7, 0.8, 1)),
        }
        const camera = new T.OrthographicCamera(-6.4, 6.4, 2, -2, 0.1, 90)
        const rows = {}
        let glints = 0
        for (const name of ['jump', 'finish', 'ice', 'rock']) {
          const scene = new T.Scene()
          const sun = new T.DirectionalLight(0xffffff, 1.6)
          sun.position.copy(light)
          scene.add(sun, new T.AmbientLight(0xffffff, 1.1))
          let y = 0,
            s = 0
          let rock
          if (name === 'rock') {
            const flat = { endless: true, treeline: Infinity, height: () => 0.16 }
            const caps = rockSnow(flat)
            // Strike straight into the crown and align the light for a visible reflection.
            caps.strike(
              [0, 0, 'rock', 4, 2],
              new T.Vector3(0, 1.94, 0),
              new T.Vector3(0, 1, 0),
              new T.Vector3(4, -14, 0),
              0.1,
              true,
            )
            const kit = forestKit(true, flat, caps)
            rock = kit.granite
            sun.position.set(0, 1, 0)
            const mesh = new T.InstancedMesh(kit.rock(true), kit.granite, 1)
            mesh.setMatrixAt(0, new T.Matrix4().makeRotationY(0.7).scale(new T.Vector3(4, 2, 2)))
            scene.add(mesh)
          } else if (name === 'ice') {
            const geo = new T.PlaneGeometry(15, 5).rotateX(-Math.PI / 2)
            geo.setAttribute('rim', new T.Float32BufferAttribute([2, 2, 2, 2], 1))
            scene.add(new T.Mesh(geo, makeIceMaterial()))
          } else {
            const field = name === 'jump' ? jumpField : downhill
            s = name === 'jump' ? EDGE + 3 / downhill.METRE : downhill.LENGTH
            y = field.height(0, s)
            piste(scene, true, field, sky)
          }
          camera.position.set(0, y + 25, -s)
          camera.up.set(0, 0, -1)
          camera.lookAt(0, y, -s)
          const capture = async () => {
            renderer.render(scene, camera)
            return renderer.readRenderTargetPixelsAsync(target, 0, 0, width, height)
          }
          const a = await capture()
          // Same eye, scene and light. Rolling the film should only reverse pixel order.
          camera.rotateZ(Math.PI)
          const b = await capture()
          if (rock) {
            // Same scrape and lighting with the old dry highlight.
            rock.shininessNode = rock.specularNode = null
            rock.shininess = 18
            rock.specular.setHex(0x141414)
            rock.needsUpdate = true
            const dry = await capture()
            for (let i = 0; i < b.length; i += 4) {
              if (b[i] > dry[i] + 5) glints++
            }
          }
          let delta = 0,
            lit = 0,
            red = 0,
            dark = 0
          for (let i = 0; i < a.length; i += 4) {
            const j = a.length - 4 - i
            delta += Math.abs(a[i] - b[j]) + Math.abs(a[i + 1] - b[j + 1]) + Math.abs(a[i + 2] - b[j + 2])
            if (a[i] > 15) lit++
            const row = Math.floor(i / (width * 4))
            if (Math.abs(row - height / 2) < 5 && a[i] > 2 * a[i + 1]) red++
            if (Math.abs(row - height / 2) < 20 && a[i] < 60) dark++
          }
          rows[name] = { lit, red, dark, delta: delta / (width * height * 3) }
        }
        const native = !!renderer.backend.isWebGPUBackend
        target.dispose()
        renderer.dispose()
        return { native, rows, glints }
      }, backend)
      assert.deepEqual(errors, [])
      assert.equal(result.native, backend === 'webgpu')
      const { rows } = result
      assert.ok(result.glints > 10 && result.glints < 3000, 'local wet granite highlight ' + result.glints)
      assert.ok(rows.jump.red > 500, 'red 3 m jump marker')
      assert.ok(rows.finish.dark > 7500 && rows.finish.dark < 12500, 'checkered downhill finish')
      for (const [name, { lit, delta }] of Object.entries(rows)) {
        assert.ok(lit > 5000, name + ' must paint')
        assert.ok(delta < 1, name + ' changed brightness with camera roll by ' + delta)
      }
    })
  }
})
