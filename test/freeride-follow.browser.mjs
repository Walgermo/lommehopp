import assert from 'node:assert/strict'
import test from 'node:test'
import { chromium } from 'playwright'
import { createServer } from 'vite'

test('Frikjøring and Fjellside follow from behind in live play and Følge replays', async (t) => {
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
  for (const free of [true, false]) {
    await page.goto(server.resolvedUrls.local[0] + 'probe')
    await checkFollow(page, free)
  }
})

async function checkFollow(page, free) {
  await page.evaluate(async (free) => {
    const { makeScene } = await import('/src/scene.js')
    const { recordSnowFrame } = await import('/src/edge-spray.js')
    const { createDescent } = await import('/src/wild.js')
    const { startFree, stepFree } = await import('/src/freeride.js')
    const { createRun, step, height } = await import('/src/physics.js')
    const { Vector3 } = await import('/node_modules/three/build/three.webgpu.js')
    const mountain = free ? createDescent(123456) : undefined
    const r = free ? startFree(0, mountain) : createRun(1)
    const frames = []
    while (r.tick < 960 && r.status === 'running') {
      if (free) stepFree(r, 0, mountain)
      else step(r, 0)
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
    const { dropFrame } = await import('/src/drop.js')
    window.release = (x, cameraMode) => {
      world.settings.camera = cameraMode
      const rider = createRun(x)
      const shot = (countdown) => {
        const frame = world.frame(rider, countdown ? 'countdown' : 'run', 2.65)
        if (countdown) frame.launch = dropFrame(2.65 - 0.000005, 2.65, false, true)
        world.draw(frame)
        camera.updateMatrixWorld()
        return new Vector3(x, rider.y, -rider.s).project(camera).y
      }
      return [shot(true), shot(false), shot(true)]
    }
    window.binding = (tick, replay, cameraMode) => {
      world.settings.camera = cameraMode
      const rider = frames[tick - 1]
      world.draw(Object.assign(world.frame(rider, 'run', tick / 120), { post: 0, replay, frames, shot: '' }))
      camera.updateMatrixWorld()
      const p = new Vector3(rider.x, rider.y, -rider.s).project(camera)
      const ground = new Vector3(rider.x, (mountain?.height ?? height)(rider.x, rider.s), -rider.s).project(camera)
      const angle = Math.atan2(camera.position.x - rider.x, camera.position.z + rider.s)
      return [(1 + p.x) / 2, (1 - p.y) / 2, (1 - ground.y) / 2, angle]
    }
  }, free)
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
      if (!free && reducedMotion === 'no-preference') {
        const releases = await page.evaluate(() =>
          ['wide', 'near'].flatMap((mode) => [-9, 0, 9].map((x) => window.release(x, mode))),
        )
        for (const [before, after, back] of releases) {
          const pixels = Math.abs(before - after) * viewport.height / 2
          assert.ok(pixels < 2, 'binding moved ' + pixels + ' px at release in ' + viewport.width)
          assert.equal(before, back)
        }
      }
      for (const { mode, tick, live, replay } of samples) {
        const label = [free ? 'Frikjøring' : 'Fjellside', viewport.width, reducedMotion, mode, tick, live, replay].join(' ')
        assert.equal(replay[3], live[3], label)
        assert.ok(Math.abs(replay[0] - 0.5) < 0.1, label)
        assert.ok(replay[1] > 0.5 && replay[1] < 0.82, label)
        assert.ok(Math.abs(replay[1] - live[1]) < 0.04, label)
        // This straight, input-free line drifts slightly with the terrain.
        // No fixed bias on the slope, over the crest or after touchdown.
        for (const view of [live, replay]) assert.ok(Math.abs(view[3]) < 0.06, label)
        if (free && tick >= 783 && tick <= 820) {
          // Both the ski and its shadow must fit above the bottom controls.
          for (const view of [live, replay]) {
            assert.ok(view[2] > view[1] + 0.12 && view[2] < 0.89, label)
          }
        }
      }
    }
  }
}
