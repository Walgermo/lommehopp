// Regression for a whole 44-unit strip of tree shadows blinking on/off at once.
import assert from 'node:assert/strict'
import test from 'node:test'
import { chromium } from 'playwright'
import { createServer } from 'vite'

test('Fjellside keeps low-sun forest shadows through the chase camera in both directions', async (t) => {
  const server = await createServer({
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { host: '127.0.0.1', port: 0, hmr: false },
  })
  t.after(() => server.close())
  await server.listen()
  const browser = await chromium.launch({ channel: 'chrome' })
  t.after(() => browser.close())
  const page = await browser.newPage({
    viewport: { width: 1024, height: 600 },
  })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('**/probe?*', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<canvas></canvas>' }),
  )
  await page.goto(server.resolvedUrls.local[0] + 'probe?renderer=webgl&grafikk=ytelse')
  const samples = await page.evaluate(async () => {
    let seed = 34
    Math.random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
    const { makeScene } = await import('/src/scene.js')
    const { Object3D } = await import('/node_modules/three/build/three.webgpu.js')
    const { createRun, step, METRE } = await import('/src/physics.js')
    const { recordSnowFrame } = await import('/src/edge-spray.js')
    const canvas = document.querySelector('canvas')
    const world = await makeScene(canvas)
    await world.ready
    world.environment('sol', 'ytelse')
    world.settings.blur = false
    const marker = new Object3D()
    world.mountGuide(marker)
    const objects = marker.parent.children
    const casters = objects.filter((m) => m.isInstancedMesh && m.castShadow && m.frustumCulled)
    const sun = objects.find((m) => m.isDirectionalLight)
    if (!casters.length || !sun) throw Error('Missing shadow fixture')
    const { width, height } = canvas
    const buffer = new OffscreenCanvas(width, height).getContext('2d', {
      willReadFrequently: true,
    })
    const rider = createRun(0)
    const frames = []
    function sample(s) {
      const state = world.frame({ ...rider, s }, 'run', rider.tick / 60)
      state.frames = frames
      world.renderer.updateFrame()
      sun.shadow.needsUpdate = true
      world.draw(state)
      buffer.drawImage(canvas, 0, 0)
      return buffer.getImageData(0, 0, width, height).data
    }
    const changes = (a, b) => {
      let n = 0
      for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) > 12) n++
      return n / (width * height)
    }
    return [87, 91, 175, 179].map((s) => {
      while (rider.s < s && rider.status === 'running') {
        step(rider, 0)
        frames.push(recordSnowFrame(rider, frames.at(-1), rider.tick / 60))
      }
      if (rider.s < s) throw Error('Could not reach ' + s)
      // Same tick, wind, light and pose. Move the chase rig 10 μm along the course.
      const delta = 5e-6 / METRE
      sample(s - delta)
      const a = sample(s - delta)
      const b = sample(s + delta)
      const c = sample(s - delta)
      // The two distant visibility edges at 87 and 175 may add scenery.
      // Neither side should lose shadows compared with drawing every caster.
      for (const caster of casters) caster.frustumCulled = false
      const lost = Math.max(changes(a, sample(s - delta)), changes(b, sample(s + delta)))
      for (const caster of casters) caster.frustumCulled = true
      // At s=91 the pine crosses the right snowbank. Average lit and shaded
      // patches so individual powder sparkles cannot decide the result.
      const red = (x) => {
        let sum = 0
        for (let j = 382; j < 398; j++) for (let i = x - 8; i < x + 8; i++) sum += a[4 * (j * width + i)]
        return sum / 256
      }
      return {
        s,
        lost,
        forward: changes(a, b),
        backward: changes(b, c),
        contrast: s === 91 ? red(800) - red(695) : null,
      }
    })
  })
  assert.deepEqual(errors, [])
  t.diagnostic(JSON.stringify(samples))
  // Guard against a blank frame or removing the shadow to make the comparison pass.
  assert.ok(samples.find(({ s }) => s === 91).contrast > 20)
  for (const { s, lost, forward, backward } of samples) {
    assert.ok(lost < 0.0001)
    const limit = s === 91 || s === 179 ? 0.003 : 0.015
    assert.ok(forward < limit && backward < limit)
  }
})
