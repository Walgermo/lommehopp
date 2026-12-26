// node --test test/pond-spray.browser.mjs
import assert from 'node:assert/strict'
import test from 'node:test'
import { chromium } from 'playwright'
import { createServer } from 'vite'

test('pond droplets paint, expand on impact, and clear on reset', async (t) => {
  const server = await createServer({
    configFile: false,
    resolve: { preserveSymlinks: true },
    optimizeDeps: { noDiscovery: true },
    server: { host: '127.0.0.1', port: 0, hmr: false },
  })
  t.after(() => server.close())
  await server.listen()
  const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] })
  t.after(() => browser.close())
  for (const backend of ['webgpu', 'webgl']) {
    await t.test(backend, async (t) => {
      const page = await browser.newPage()
      t.after(() => page.close())
      const errors = []
      page.on('pageerror', (error) => errors.push(error.message))
      page.on('console', (msg) => {
        if (msg.type() === 'error') errors.push(msg.text())
      })
      await page.route('**/probe', (route) => route.fulfill({ contentType: 'text/html', body: '<canvas></canvas>' }))
      await page.goto(server.resolvedUrls.local[0] + 'probe')
      const result = await page.evaluate(async (backend) => {
        const T = await import('/node_modules/three/build/three.webgpu.js')
        const { createSpray } = await import('/src/pond/spray.js')
        const { stepWithTrail } = await import('/src/pond/wake.js')
        const { createRun, DT } = await import('/src/pond/physics.js')
        const renderer = new T.WebGPURenderer({ forceWebGL: backend === 'webgl', antialias: false })
        await renderer.init()
        if (backend === 'webgpu' && !renderer.backend.isWebGPUBackend) return null
        const scene = new T.Scene()
        const camera = new T.PerspectiveCamera(50, 2, 0.1, 100)
        const target = new T.RenderTarget(512, 256)
        const spray = createSpray(scene, { mobile: false, tier: 1 })
        const run = createRun()
        // Isolate the airborne layer. A bright sheet could otherwise hide a
        // missing vertex varying or invisible point primitives.
        async function sample() {
          for (const layer of scene.getObjectByName('pondSpray').children)
            if (layer.name !== 'pondDroplets') layer.visible = false
          camera.position.set(0, 2, 8 - run.s)
          camera.lookAt(0, 0.5, 1 - run.s)
          renderer.setRenderTarget(target)
          renderer.render(scene, camera)
          renderer.setRenderTarget(null)
          const bytes = await renderer.readRenderTargetPixelsAsync(target, 0, 0, 512, 256)
          let lit = 0,
            top = 256,
            bottom = 0
          for (let i = 0; i < bytes.length; i += 4) {
            if (bytes[i + 2] <= 10) continue
            const y = Math.floor(i / (512 * 4))
            top = Math.min(top, y)
            bottom = Math.max(bottom, y)
            lit++
          }
          return { lit, height: lit ? bottom - top + 1 : 0 }
        }
        while (!run.done && run.tick < 564) {
          stepWithTrail(run, run.phase === 'snow' ? 1 : 0)
          if (run.tick % 4 === 0) spray.update(run, run.tick * DT)
        }
        const skim = await sample()
        while (!run.done && (!run.crashAt || run.tick < run.crashAt + 32)) {
          stepWithTrail(run, 1)
          if (run.tick % 4 === 0) spray.update(run, run.tick * DT)
        }
        const splash = await sample()
        spray.reset()
        const cleared = await sample()
        spray.dispose()

        // Freeze the spray at y=0, then pass a crest and a trough under it.
        // Both the sheet and the drops must return on the exposed side.
        const { createWaveFieldCPU, pondWaveGrid } = await import('/src/gpu/wave-field.js')
        const grid = pondWaveGrid(1)
        const field = createWaveFieldCPU(grid)
        const contact = createSpray(scene, { tier: 1, field })
        contact.update({ ...createRun(), tick: 1, entryAt: 1, s: 80 }, DT)
        const drops = scene.getObjectByName('pondDroplets')
        const sheet = drops.parent.children.find((o) => o.geometry?.attributes.film)
        drops.geometry.instanceCount = 2
        const { particleCenter, birth, speed } = drops.geometry.attributes
        for (let i = 0; i < 2; i++) {
          particleCenter.setXYZ(i, i ? 1 : -1, 0, -80)
          speed.setXYZ(i, 0, 0, 0)
          birth.setXYZW(i, DT, 1, 0.24, 0)
        }
        const { position, film, uv } = sheet.geometry.attributes
        for (let i = 0; i < position.count; i++) {
          position.setXYZ(i, 4 * uv.getX(i) - 2, 0, 2 * uv.getY(i) - 81)
          film.setXYZ(i, uv.getX(i), uv.getY(i), 1)
        }
        camera.position.set(0, 4, -76)
        camera.lookAt(0, 0, -80)
        const halves = []
        for (const sign of [1, -1]) {
          for (let row = 0; row < grid.rows; row++) {
            if (Math.abs(grid.entry + row / grid.ds - 80) > 2) continue
            for (let col = 0; col < grid.cols; col++) {
              const level = (col < grid.cols / 2 ? sign : -sign) * 0.2
              field.map.image.data[4 * (row * grid.cols + col)] = 128 + 320 * level
            }
          }
          field.map.needsUpdate = true
          for (const layer of [drops, sheet]) {
            drops.visible = layer === drops
            sheet.visible = layer === sheet
            renderer.setRenderTarget(target)
            renderer.render(scene, camera)
            renderer.setRenderTarget(null)
            const bytes = await renderer.readRenderTargetPixelsAsync(target, 0, 0, 512, 256)
            const lit = [0, 0]
            for (let i = 0; i < bytes.length; i += 4) {
              const x = ((i / 4) % 512) - 256
              if (Math.abs(x) > 24 && bytes[i + 2] > 10) lit[x < 0 ? 0 : 1]++
            }
            halves.push(sign === 1 ? lit : lit.reverse())
          }
        }
        contact.dispose()
        field.map.dispose()
        target.dispose()
        renderer.dispose()
        return { skim, splash, cleared, halves }
      }, backend)
      if (!result) return t.skip('No native WebGPU adapter')
      assert.deepEqual(errors, [])
      // Both frames should light up more pixels than the entire 5,040-instance pool.
      assert.ok(result.skim.lit > 5_040, JSON.stringify(result))
      assert.ok(result.splash.lit > 5_040 && result.splash.height > result.skim.height, JSON.stringify(result))
      assert.equal(result.cleared.lit, 0)
      t.diagnostic(JSON.stringify(result.halves))
      for (const [covered, open] of result.halves) {
        assert.equal(covered, 0)
        assert.ok(open > 40)
      }
    })
  }
})
