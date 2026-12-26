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
        const { gallerySky } = await import('/src/rush/gallery-sky.js')
        const renderer = new T.WebGPURenderer({ forceWebGL: backend === 'webgl' })
        const { calderaReady } = await import('/src/gpu/caldera.js')
        await Promise.all([renderer.init(), calderaReady('snow', 'plaster', 'wetrock')])
        if (backend === 'webgpu' && !renderer.backend.isWebGPUBackend) throw Error('Expected native WebGPU')
        const scene = new T.Scene()
        const course = createCourse(152)
        const sky = new T.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1)
        sky.needsUpdate = true
        const keyLight = new T.DirectionalLight(0xffffff, 5.42)
        const terrain = slopes(scene, course, false, 1, null, { value: sky }, keyLight)
        const sun = new T.DirectionalLight(0xffefe0, 1.45)
        sun.position.set(-1, 1, 0.3)
        const ambient = new T.AmbientLight(0xddeeff, 1.5)
        scene.add(ambient, sun)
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
        async function grooves(sink) {
          for (let i = 0; i <= 30; i++) {
            const s = 32 + i / 7
            terrain.show(34, i / 60, 0, [{ id: 1, x: 0, s, y: course.height(0, s), yaw: 0, lean: 0, sink }], 0)
          }
          return shot(0, 34, 5)
        }
        // Ordinary packed-snow penetration is only about one comb height.
        const shallow = await grooves(0.013)
        const track = await grooves(0.056)
        terrain.show(34, 0.5, 0, [], 1)
        const split = await shot(0, 34, 5)
        terrain.show(34, 0, 0, [], 0)
        const reset = await shot(0, 34, 5)
        let shallowCut = 0, cut = 0, leak = 0, blank = 0
        for (let i = 0; i < base.length; i += 4) {
          if (base[i] - shallow[i] > 16) shallowCut++
          if (base[i] - track[i] > 16) cut++
          if (Math.abs(split[i] - base[i]) > 8 || Math.abs(reset[i] - base[i]) > 8) leak++
          if (track[i] + track[i + 1] + track[i + 2] < 10) blank++
        }
        // The sky contributes to exposed ice only. Compare the same
        // surface with a black and a white environment.
        async function skyResponse(x, s) {
          terrain.show(s, 0, x, [], 0)
          sky.image.data.fill(0, 0, 3)
          sky.needsUpdate = true
          const dark = await shot(x, s, 4)
          sky.image.data.fill(255)
          sky.needsUpdate = true
          const bright = await shot(x, s, 4)
          let n = 0
          for (let i = 0; i < dark.length; i += 4) if (bright[i] - dark[i] >= 3) n++
          return n
        }
        const ice = await skyResponse(0, 220)
        const snow = await skyResponse(0, 34)
        const roof = course.glades[1]
        const covered = await skyResponse(roof.x, roof.s)
        // Sample the same patch with each source on its own. The roof
        // visibility belongs to the sky. Sunlight has its own shadow map.
        sky.image.data.fill(0, 0, 3)
        sky.needsUpdate = true
        async function meanRed(s, direct, indirect) {
          sun.intensity = direct
          ambient.intensity = indirect
          renderer.updateFrame()
          const pixels = await shot(roof.x, s, 2)
          let sum = 0
          for (let i = 0; i < pixels.length; i += 4) sum += pixels[i]
          return (sum * 4) / pixels.length
        }
        const open = await meanRed(roof.s, 0, 1.5)
        const direct = await meanRed(roof.s, 1.5, 0)
        const gallery = gallerySky(course)
        const receivers = new Set()
        scene.traverse(({ material }) => {
          if (material?.isMeshLambertNodeMaterial) receivers.add(material)
        })
        receivers.forEach(gallery.apply)
        const sheltered = await meanRed(roof.s, 0, 1.5)
        const key = await meanRed(roof.s, 1.5, 0)
        // Cross both portals and the support boundary in both directions.
        // Keep simulation, snow patch, camera height offset and lights fixed.
        let jump = 0
        for (const s of [roof.entry, roof.exit, roof.s - 32, roof.s + 32]) {
          const samples = []
          for (const step of [-1, 0, 1, 0, -1]) samples.push(await meanRed(s + step / 16000, 0, 1.5))
          jump = Math.max(jump, Math.max(...samples) - Math.min(...samples))
        }
        gallery.dispose()
        const restored = await meanRed(roof.s, 0, 1.5)
        // With a black sky and both lights off, ice should emit no
        // solar highlights. The old emitter left 1295 hot pixels here.
        sun.intensity = ambient.intensity = 0
        renderer.updateFrame()
        const hot = await count(0, 220, 4, (red) => red >= 4)
        // At s=440 the picnic shelf blocks sunlight at x=0. The same
        // strip is exposed at x=6. Keep the ordinary moving caster layer.
        renderer.shadowMap.enabled = true
        renderer.shadowMap.type = T.PCFShadowMap
        scene.remove(sun)
        scene.add(keyLight, keyLight.target)
        const axis = new T.Vector3(-0.84, 0.48, -0.62).normalize()
        keyLight.target.position.set(0, course.height(0, 440), -440)
        keyLight.position.copy(keyLight.target.position).addScaledVector(axis, 126)
        keyLight.castShadow = true
        const shadow = keyLight.shadow
        Object.assign(shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 3, far: 245 })
        shadow.camera.updateProjectionMatrix()
        shadow.mapSize.setScalar(1024)
        shadow.normalBias = 0.023
        shadow.bias = -0.00023
        terrain.show(440, 0, 0, [], 0)
        async function patch(x) {
          renderer.updateFrame()
          const pixels = await shot(x, 440, 0.7)
          let sum = 0
          for (let i = 0; i < pixels.length; i += 4) sum += pixels[i]
          return (sum * 4) / pixels.length
        }
        const bank = await patch(0)
        const clear = await patch(6)
        const box = new T.Mesh(new T.BoxGeometry(2, 2, 2), new T.MeshBasicNodeMaterial())
        box.castShadow = true
        box.position.set(6, course.height(6, 440), -440).addScaledVector(axis, 4)
        scene.add(box)
        const blocked = await patch(6)
        const layers = shadow.camera.layers.mask
        shadow.camera.layers.set(0)
        const unblocked = await patch(0)
        shadow.camera.layers.mask = layers
        const back = await patch(0)
        keyLight.intensity = 0
        ambient.intensity = 1.5
        const indirect = await patch(0)
        shadow.camera.layers.set(0)
        const control = await patch(0)
        box.geometry.dispose()
        box.material.dispose()
        shadow.dispose()
        sky.dispose()
        terrain.dispose()
        target.dispose()
        renderer.dispose()
        return { cliff: { bank, clear, blocked, unblocked, back, indirect, control }, start, arrows, guides, shallowCut, cut, leak, blank, ice, snow, covered, open, sheltered, direct, key, hot, jump, restored }
      }, backend)
      assert.deepEqual(errors, [])
      assert.ok(result.start > 500 && result.arrows > 5000 && result.guides > 100, JSON.stringify(result))
      assert.ok(result.shallowCut > 1000, JSON.stringify(result))
      assert.ok(result.cut > 1000, JSON.stringify(result))
      const { bank, clear, blocked, unblocked, back, indirect, control } = result.cliff
      t.diagnostic(JSON.stringify(result.cliff))
      assert.ok(clear > 5 && unblocked > 5 && indirect > 5)
      assert.equal(indirect, control)
      assert.ok(bank < unblocked * 0.2 && blocked < clear * 0.2)
      assert.ok(Math.abs(back - bank) < 0.1)
      assert.equal(result.leak, 0)
      assert.equal(result.blank, 0)
      assert.ok(result.ice > 10000, JSON.stringify(result))
      assert.equal(result.snow, 0)
      assert.equal(result.covered, 0)
      assert.equal(result.hot, 0)
      assert.ok(result.sheltered < result.open * 0.5 && result.sheltered > result.open * 0.3, JSON.stringify(result))
      assert.equal(result.key, result.direct)
      assert.equal(result.restored, result.open)
      assert.ok(result.jump < 0.1, JSON.stringify(result))
    })
  }
})
