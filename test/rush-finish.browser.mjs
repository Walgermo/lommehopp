import assert from 'node:assert/strict'
import test from 'node:test'
import { chromium } from 'playwright'
import { createServer } from 'vite'

test('Fjordrush centres the chase, clears both ski trajectories and tints only submerged views', async (t) => {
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
      const page = await browser.newPage({ viewport: { width: 512, height: 288 }, reducedMotion: 'no-preference' })
      t.after(() => page.close())
      const errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      page.on('console', (m) => {
        if (m.type() === 'error' || /THREE\.TSL/.test(m.text())) errors.push(m.text())
      })
      await page.route('**/probe?*', (route) =>
        route.fulfill({ contentType: 'text/html', body: '<canvas></canvas>' }),
      )
      await page.goto(server.resolvedUrls.local[0] + 'probe?grafikk=ytelse&renderer=' + backend)
      const result = await page.evaluate(async () => {
        const T = await import('/node_modules/three/build/three.webgpu.js')
        const { makeView } = await import('/src/rush/view.js')
        const { ridersReady } = await import('/src/rush/riders.js')
        const { createCourse } = await import('/src/rush/course.js')
        const { createRace } = await import('/src/rush/race.js')
        const course = createCourse(123456)
        const view = await makeView(document.querySelector('canvas'), document.createElement('div'))
        await Promise.all([view.ready, ridersReady])
        view.setCourse(course)
        const { renderer } = view
        const target = new T.RenderTarget(512, 288)
        const chase = []
        const players = [{ id: 'chase', name: 'Test', color: '#f03527', start: 0.125 }]
        const straight = createRace(course, players)
        straight.players = players
        const rider = straight.riders[0]
        rider.s = 30
        rider.y = course.height(rider.x, rider.s)
        for (const mode of ['near', 'wide']) {
          view.camera = mode
          view.draw(straight, rider.id, 'race', null)
          const { position } = view.pose
          chase.push([position.x - rider.x, position.z + rider.s, view.pose.getWorldDirection(new T.Vector3()).x])
        }
        // Keep the pier behind the camera after landing. A clearance ray
        // against the extended lip used to put the eye 26 units overhead.
        const landing = []
        for (const mode of ['near', 'wide']) {
          view.camera = mode
          for (const skim of [false, true]) {
            const s = skim ? course.iceEdge(0) + 8 : course.length + 19
            const y = skim ? 0.04 : course.iceY
            Object.assign(rider, { x: 0, s, y, v: 26, skim: skim ? course.iceEdge(0) : 0 })
            view.draw(straight, rider.id, 'race', null)
            const project = (height) => new T.Vector3(0, y + height, -s).project(view.pose).y
            landing.push([view.pose.position.y, project(0), project(1.5)])
          }
        }
        const s = course.iceEdge(0) + 1
        const red = []
        let changed = 0
        let dryTint = false
        for (const id of ['a', 'b']) {
          const players = [{ id, name: 'Test', color: '#f03527', start: 0 }]
          const race = createRace(course, players)
          race.players = players
          const r = race.riders[0]
          Object.assign(r, { y: 0, s, finish: 42000, finishX: 0, finishS: s, v: 27, vy: 0, tilt: -0.08 })
          r.stats.splash = 162
          const draw = async (age) => {
            race.time = 42 + age
            renderer.setRenderTarget(target)
            view.draw(race, id, 'race', null)
            return renderer.readRenderTargetPixelsAsync(target, 0, 0, 512, 288)
          }
          for (const age of [0.33, 0.52, 0.68, 0.9]) {
            const pixels = await draw(age)
            let suit = 0
            for (let i = 0; i < pixels.length; i += 4)
              if (pixels[i] > pixels[i + 1] + 42 && pixels[i] > pixels[i + 2] + 30) suit++
            red.push(suit)
            if (id !== 'a' || age !== 0.68) continue
            // Suppress only the tint. The ski and rider stay in exactly the same pose.
            renderer.setRenderObjectFunction(function (object, ...args) {
              if (object.name !== 'underwaterTint') this.renderObject(object, ...args)
            })
            const clear = await draw(age)
            renderer.setRenderObjectFunction(null)
            for (let i = 0; i < pixels.length; i += 4)
              if (pixels[i + 2] !== clear[i + 2] || pixels[i + 1] !== clear[i + 1]) changed++
          }
          renderer.setRenderObjectFunction(function (object, ...args) {
            if (object.name === 'underwaterTint') dryTint = true
            this.renderObject(object, ...args)
          })
          await draw(0.95)
          renderer.setRenderObjectFunction(null)
        }
        renderer.setRenderTarget(null)
        target.dispose()
        return { chase, landing, red, changed, dryTint, gpu: !!renderer.backend.isWebGPUBackend }
      })
      assert.deepEqual(errors, [])
      if (backend === 'webgpu' && !result.gpu) return t.skip('No native WebGPU adapter')
      for (const [side, back, pan] of result.chase) {
        assert.equal(side, 0)
        assert.ok(back > 0)
        assert.ok(Math.abs(pan) < 1e-6)
      }
      for (const [eye, ski, helmet] of result.landing) {
        assert.ok(eye > 2 && eye < 8, JSON.stringify(result.landing))
        assert.ok(ski > -1 && helmet < 1 && helmet - ski > 0.2, JSON.stringify(result.landing))
      }
      assert.ok(result.red.every((pixels) => pixels > 1000), JSON.stringify(result))
      assert.ok(result.changed > 512 * 288 * 0.95, JSON.stringify(result))
      assert.equal(result.dryTint, false)
    })
  }
})
