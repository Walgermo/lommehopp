// A fixed camera isolates the pond from the moving rider, sky and flags.
import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { PNG } from 'pngjs'
import { createServer } from 'vite'

test('Vannsklie is still until contact, focuses sunlight in the wake and resets cleanly', async (t) => {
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
        const { createWater } = await import('/src/pond/water.js')
        const { stepWithTrail } = await import('/src/pond/wake.js')
        const { createRun, HZ } = await import('/src/pond/physics.js')
        const renderer = new T.WebGPURenderer({
          canvas: document.querySelector('canvas'),
          forceWebGL: backend === 'webgl',
        })
        const { calderaReady } = await import('/src/gpu/caldera.js')
        await Promise.all([renderer.init(), calderaReady('pebbles')])
        renderer.setSize(512, 320)
        const scene = new T.Scene()
        const camera = new T.PerspectiveCamera(100, 512 / 320, 0.1, 100)
        camera.position.set(0, 2.65, -71)
        camera.up.set(0, 0, -1)
        camera.lookAt(0, 0, -71)
        const sun = new T.DirectionalLight()
        sun.position.set(0.05, 0.18, -0.982)
        let water, run
        window.drawPond = (tick, intensity) => {
          if (intensity !== undefined) {
            water?.dispose()
            sun.intensity = intensity
            water = createWater(scene, { renderer, camera, sun, tier: 0 })
            run = createRun()
          } else if (tick < run.tick) {
            water.reset()
            run = createRun()
          }
          while (run.tick < tick) {
            stepWithTrail(run, run.phase === 'snow' ? 1 : 0)
            if (run.tick % 2 === 0) water.update(run, run.tick / HZ)
          }
          water.update(run, run.tick / HZ)
          renderer.render(scene, camera)
          return [!!renderer.backend.isWebGPUBackend, water.field.gpu]
        }
        // Isolate the low-tier reflected arch from water, sun and gate
        // colour. Only its print changes, with no actual arch in the scene.
        const print = new T.DataTexture(new Uint8Array([255, 0, 0, 255]), 1, 1)
        const arch = { map: print, span: 11.8, rise: 8.4, radius: 1.54, base: 1.12, s: 192 }
        let flat
        window.archView = ([x, red]) => {
          if (!flat) {
            water.dispose()
            flat = createWater(scene, { renderer, camera, sun, tier: 0, arch })
            flat.update(createRun(), 0)
          }
          print.image.data[0] = red ? 255 : 0
          print.needsUpdate = true
          camera.position.set(x, 4.55, -85)
          camera.lookAt(0, 0, -120)
          renderer.render(scene, camera)
          // Project the real tube's front arc across the flat plane at y=0.
          const project = (u, y) => {
            const p = new T.Vector3(u, -y, -arch.s + arch.radius).project(camera)
            return [Math.floor(256 * (1 + p.x)), Math.floor(160 * (1 - p.y))]
          }
          return [project(0, 9.52), project(0, 4), project(11.4, 3), project(11.4, 1.3)]
        }
        window.chase = () => {
          camera.fov = 42.56
          camera.updateProjectionMatrix()
          camera.up.set(0, 1, 0)
          camera.position.set(0, 4.55, 15 - run.s)
          camera.lookAt(0, 0.6, -run.s)
        }
        return window.drawPond(0, 4)
      }, backend)
      assert.deepEqual(gpu, [backend === 'webgpu', backend === 'webgpu'])
      const shot = async (tick, intensity) => {
        await page.evaluate(([n, power]) => window.drawPond(n, power), [tick, intensity])
        return PNG.sync.read(await page.screenshot()).data
      }
      const still = await shot(0)
      assert.ok(still.equals(await shot(400)), 'no movement down the ramp')
      // The ski enters at s=54. The still water below the camera (s=71)
      // cannot change reflectance before the wave arrives.
      const entry = await shot(404)
      let delta = 0
      for (let i = 0; i < still.length; i++) delta += Math.abs(still[i] - entry[i])
      t.diagnostic(JSON.stringify({ entryDelta: delta / still.length }))
      assert.ok(delta / still.length < 1, 'distant water flashed at ski entry')
      const lit = await shot(530)
      assert.ok(!lit.equals(await shot(552)), 'the wake must evolve')
      assert.ok(still.equals(await shot(0)), 'reset must remove all wave history')
      const unlit = await shot(530, 0)
      // Specular highlights only add light. Both darker and brighter patches
      // on the same bed demonstrate redistribution by the refracted rays.
      let darker = 0,
        brighter = 0
      for (let i = 1; i < lit.length; i += 4) {
        if (lit[i] < unlit[i] - 3) darker++
        if (lit[i] > unlit[i] + 3) brighter++
      }
      t.diagnostic(JSON.stringify({ darker, brighter }))
      assert.ok(darker > 100 && brighter > 100, 'missing wake caustics')
      // At a low sun angle the race camera used to see a solid white
      // disk following the skis. Leave room for isolated bright glints
      // and verify that direct sunlight still contributes to the wake.
      await page.evaluate(() => window.chase())
      const shade = await shot(530)
      const chase = await shot(530, 4)
      let hot = 0, glints = 0
      for (let y = 182; y < 310; y++) {
        for (let x = 180; x < 332; x++) {
          const i = 4 * (y * 512 + x)
          if (chase[i] > 220) hot++
          if (chase[i] > shade[i] + 35) glints++
        }
      }
      t.diagnostic(JSON.stringify({ hot, glints }))
      assert.ok(hot < 0.02 * 152 * 128, 'solar glare covers more than 2% of the wake crop')
      assert.ok(glints > 100, 'missing low-angle sun glints')
      // A 10 μm crossing in both directions, plus normal lateral motion.
      const e = 0.0000625
      let previous
      for (const x of [-2, -e, e, -e, 2]) {
        const sample = async (red) => {
          const points = await page.evaluate((args) => window.archView(args), [x, red])
          const { data } = PNG.sync.read(await page.screenshot())
          return { data, probes: points.map(([u, v]) => data[4 * (512 * v + u)]) }
        }
        const black = await sample(false)
        const red = await sample(true)
        const gain = red.probes.map((value, i) => value - black.probes[i])
        t.diagnostic(JSON.stringify({ x, gain }))
        assert.ok(gain[0] > 40 && gain[2] > 40, 'missing arch or leg')
        assert.ok(gain[1] < 2 && gain[3] < 2, 'print in opening or behind ramp')
        if (Math.abs(x) === e) {
          const signal = new Int16Array(512 * 320)
          let peak = 0
          for (let i = 0; i < signal.length; i++) {
            signal[i] = red.data[4 * i] - black.data[4 * i]
            if (previous) peak = Math.max(peak, Math.abs(previous[i] - signal[i]))
          }
          if (previous) t.diagnostic(JSON.stringify({ x, peak }))
          assert.ok(peak < 4, 'reflected arch flashed')
          previous = signal
        }
      }
      assert.deepEqual(errors, [])
    })
  }
})
