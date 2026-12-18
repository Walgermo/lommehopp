// Run with node --test test/toy-reflection.browser.mjs. Keep the light rig
// fixed while changing only the reflection, then tilt the local snow plane.
import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'

test('Hopperen speiler aktiv himmel og lokal snøflate uten å endre lyskildene', async (t) => {
  const server = await createServer({
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { host: '127.0.0.1', port: 0, hmr: false },
  })
  t.after(() => server.close())
  await server.listen()
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--mute-audio', '--enable-unsafe-webgpu'],
  })
  t.after(() => browser.close())
  const page = await browser.newPage()
  const errors = []
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.route('**/probe', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<canvas></canvas>' }),
  )
  await page.goto(server.resolvedUrls.local[0] + 'probe')
  const [day, night, slope, reset] = await page.evaluate(async () => {
    const T = await import('/node_modules/three/build/three.webgpu.js')
    const { makeSky } = await import('/src/sky.js')
    const { createJumper } = await import('/src/jumper.js')
    const renderer = new T.WebGPURenderer({ forceWebGL: true })
    await renderer.init()
    const scene = new T.Scene()
    const camera = new T.PerspectiveCamera(37, 1, 0.05, 100)
    camera.position.set(2.12, 1.39, -2.1)
    camera.lookAt(0, 0.76, -0.37)
    const { uniforms, setNight } = makeSky(renderer)
    const jumper = createJumper(uniforms, { obstacles: [] })
    scene.add(jumper.root, new T.HemisphereLight(0xa7caff, 0xd7e4ff, 1.94))
    const target = new T.RenderTarget(192, 192)
    async function sample() {
      renderer.setRenderTarget(target)
      renderer.render(scene, camera)
      renderer.setRenderTarget(null)
      const buffer = await renderer.readRenderTargetPixelsAsync(target, 0, 0, 192, 192)
      return buffer.reduce((sum, byte, i) => sum + (i % 4 === 3 ? 0 : byte), 0)
    }
    uniforms.toySky.capture()
    const day = await sample()
    setNight(true)
    uniforms.toySky.capture()
    const night = await sample()
    uniforms.toySky.snowNormal.value.set(0, 1, -0.8).normalize()
    const slope = await sample()
    uniforms.toySky.snowNormal.value.set(0, 1, 0)
    setNight(false)
    uniforms.toySky.capture()
    return [day, night, slope, await sample()]
  })
  assert.deepEqual(errors, [])
  assert.ok(day > night && night > 0)
  assert.notEqual(slope, night)
  assert.equal(reset, day)
})
