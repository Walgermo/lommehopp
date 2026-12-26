// node --test test/park-piste.browser.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'

test('park grooves follow ground contact and persist across attempts', async (t) => {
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
      await page.route('**/probe', (route) => route.fulfill({ contentType: 'text/html', body: '<canvas></canvas>' }))
      await page.goto(server.resolvedUrls.local[0] + 'probe')
      const samples = await page.evaluate(async (backend) => {
        const T = await import('/node_modules/three/build/three.webgpu.js')
        const { piste } = await import('/src/park/view.js')
        const { pisteHistory } = await import('/src/park/snow.js')
        const { lips, createRun, height, step } = await import('/src/park/physics.js')
        const renderer = new T.WebGPURenderer({ forceWebGL: backend === 'webgl' })
        const { calderaReady } = await import('/src/gpu/caldera.js')
        await Promise.all([renderer.init(), calderaReady('snow')])
        if (backend === 'webgpu' && !renderer.backend.isWebGPUBackend) throw Error('Expected native WebGPU')
        const scene = new T.Scene()
        scene.add(new T.AmbientLight(0xffffff, 2.5))
        const camera = new T.OrthographicCamera(-2, 2, 1, -1, 0.01, 100)
        camera.up.set(0, 0, -1)
        const target = new T.RenderTarget(256, 128)
        renderer.setRenderTarget(target)
        const history = pisteHistory()
        const update = piste(scene, history)
        const blank = createRun()
        const run = createRun()
        while (!run.done) step(run, 0)

        // Aim straight down. Average a 9 cm square (green for grooves)
        // to avoid single-grain differences between shader backends.
        async function sample(state, s, x = 0, dye = false) {
          update(state)
          camera.position.set(x, height(s) + 10, -s)
          camera.lookAt(x, height(s), -s)
          renderer.render(scene, camera)
          const pixels = await renderer.readRenderTargetPixelsAsync(target, 125, 61, 6, 6)
          let sum = 0
          for (let i = 0; i < pixels.length; i += 4) {
            sum += dye ? pixels[i] - pixels[i + 2] : pixels[i + 1]
          }
          return sum / 36
        }
        const rows = []
        const light = { ...run, landings: run.landings.map((hit) => ({ ...hit, impact: 0 })) }
        const skid = { ...run, landings: run.landings.map((hit) => ({ ...hit, crash: true, skid: 2 })) }
        for (const [i, lip] of lips.entries()) {
          const s = run.landings[i].s + 0.5
          // Compare chroma, since the cut walls are darker than the deck.
          rows.push({
            lipRed: await sample(blank, lip, 0, true),
            sideRed: await sample(blank, lip, 2.85, true),
            lineBlue: await sample(blank, lip - 1, 2.27, true),
            backBlue: await sample(blank, lip + 1, 2.27, true),
            fresh: await sample(blank, lip - 2),
            pressed: await sample(run, lip - 2),
            untouched: await sample(blank, lip + 4),
            flight: await sample(run, lip + 4),
            loaded: await sample(run, s),
            unloaded: await sample(light, s),
            edge: await sample(run, s, 0.375),
            skid: await sample(skid, s, 0.375),
            away: await sample(blank, s, 1.5),
          })
        }
        history.record(run)
        for (const [i, lip] of lips.entries()) {
          rows[i].prior = await sample(blank, lip - 2)
          rows[i].priorFlight = await sample(blank, lip + 4)
          rows[i].priorAway = await sample(blank, run.landings[i].s + 0.5, 1.5)
        }
        target.dispose()
        renderer.dispose()
        return rows
      }, backend)
      for (const s of samples) {
        assert.ok(s.lipRed > 60 && s.sideRed < 0, JSON.stringify(s))
        assert.ok(s.lineBlue < s.backBlue - 25, JSON.stringify(s))
        assert.ok(s.fresh > s.pressed + 8, 'fresh groove')
        assert.ok(s.fresh > s.prior + 8, 'packed history')
        assert.ok(s.unloaded > s.loaded + 8, 'landing compression')
        assert.ok(s.edge > s.skid + 8, 'a crash widens the groove')
        assert.equal(s.flight, s.untouched, 'no groove while airborne')
        assert.equal(s.priorFlight, s.untouched, 'flight gap preserved')
        assert.equal(s.priorAway, s.away, 'no full-width history stripe')
      }
    })
  }
})
