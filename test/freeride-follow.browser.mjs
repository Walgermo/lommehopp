import assert from 'node:assert/strict'
import test from 'node:test'
import { chromium } from 'playwright'
import { createServer } from 'vite'

test('Frikjøring keeps the bindings in frame when seeking through a Følge replay', async (t) => {
  const server = await createServer({
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { host: '127.0.0.1', port: 0, hmr: false },
  })
  t.after(() => server.close())
  await server.listen()
  const browser = await chromium.launch({ channel: 'chrome' })
  t.after(() => browser.close())
  const page = await browser.newPage()
  await page.route('**/probe', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<canvas></canvas>' }),
  )
  await page.goto(server.resolvedUrls.local[0] + 'probe')
  await page.evaluate(async () => {
    const { makeScene } = await import('/src/scene.js')
    const { recordSnowFrame } = await import('/src/edge-spray.js')
    const { createDescent } = await import('/src/wild.js')
    const { startFree, stepFree } = await import('/src/freeride.js')
    const { Euler, Vector3 } = await import('/node_modules/three/build/three.webgpu.js')
    const mountain = createDescent(123456)
    const r = startFree(0, mountain)
    const frames = []
    while (r.tick < 960 && r.status === 'running') {
      stepFree(r, 0, mountain)
      frames.push(recordSnowFrame(r, frames.at(-1)))
    }
    const world = await makeScene(document.querySelector('canvas'), false, mountain)
    await world.ready
    world.environment('sol', 'ytelse')
    world.settings.blur = false
    // Capture the final chase projection without submitting a GPU frame for every seek.
    let camera
    world.renderer.render = (_, view) => {
      camera = view
    }
    window.binding = (tick, replay, cameraMode) => {
      world.settings.camera = cameraMode
      const rider = frames[tick - 1]
      world.draw(rider, 'run', tick / 120, 0, replay, frames, '')
      camera.updateMatrixWorld()
      const p = new Vector3(rider.x, rider.y, -rider.s).project(camera)
      const ground = new Vector3(rider.x, mountain.height(rider.x, rider.s), -rider.s).project(camera)
      // Project an inner 2.4 units of the 2.65-unit deck. The side view
      // must show separate ends even where the ski points down the lens.
      const axis = new Vector3(0, 0, -1.2).applyEuler(
        new Euler(rider.pitch, -rider.yaw, rider.roll, 'YXZ'),
      )
      const origin = new Vector3(rider.x, rider.y, -rider.s)
      const tip = origin.clone().add(axis).project(camera)
      const tail = origin.sub(axis).project(camera)
      const span = Math.abs(tip.x - tail.x) * innerWidth / 2
      return [(1 + p.x) / 2, (1 - p.y) / 2, (1 - ground.y) / 2, span]
    }
  })
  for (const viewport of [{ width: 1280, height: 720 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport)
    for (const reducedMotion of ['reduce', 'no-preference']) {
      await page.emulateMedia({ reducedMotion })
      const samples = await page.evaluate(async () => {
        await new Promise(requestAnimationFrame)
        const out = []
        for (const mode of ['wide', 'near']) {
          for (const tick of [868, 661, 783, 808, 820, 872, 930, 868]) {
            const live = window.binding(tick, false, mode)
            const replay = window.binding(tick, true, mode)
            out.push({ mode, tick, live, replay })
          }
        }
        return out
      })
      for (const { mode, tick, live, replay } of samples) {
        const label = [viewport.width, reducedMotion, mode, tick, live, replay].join(' ')
        assert.ok(Math.abs(replay[0] - 0.5) < 0.1, label)
        assert.ok(replay[1] > 0.5 && replay[1] < 0.82, label)
        assert.ok(Math.abs(replay[1] - live[1]) < 0.04, label)
        if (tick >= 783 && tick <= 820) {
          // Both the ski and its shadow must fit above the bottom controls.
          for (const view of [live, replay]) {
            assert.ok(view[2] > view[1] + 0.12 && view[2] < 0.89, label)
            if (reducedMotion === 'no-preference') assert.ok(view[3] > 24, label)
          }
        }
      }
    }
  }
})
