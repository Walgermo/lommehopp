// Run with node --test test/toy-reflection.browser.mjs. Keep the light rig
// fixed while changing only the reflection, then tilt the local snow plane.
import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'

async function withProbe(t, run) {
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
  const result = await run(page)
  assert.deepEqual(errors, [])
  return result
}

test('Hopperen speiler aktiv himmel og lokal snøflate uten å endre lyskildene', async (t) => {
  const [day, night, slope, reset] = await withProbe(t, (page) =>
    page.evaluate(async () => {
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
    }),
  )
  assert.ok(day > night && night > 0)
  assert.notEqual(slope, night)
  assert.equal(reset, day)
})

test('Iris wet / metal / immersion diverge under fixed lights (optics imports)', async (t) => {
  const { dryDielectric, wetDielectric, dryMetal, immersed } = await withProbe(t, (page) =>
    page.evaluate(async () => {
      const T = await import('/node_modules/three/build/three.webgpu.js')
      const { makeSky } = await import('/src/sky.js')
      const { applyToyReflection } = await import('/src/toy-reflection.js')
      const { ETA_WATER } = await import('/src/gpu/optics.js')
      const renderer = new T.WebGPURenderer({ forceWebGL: true })
      await renderer.init()
      const scene = new T.Scene()
      const camera = new T.PerspectiveCamera(40, 1, 0.05, 40)
      camera.position.set(0, 0.35, 1.15)
      camera.lookAt(0, 0.2, 0)
      const { uniforms } = makeSky(renderer)
      uniforms.toySky.capture()
      scene.add(new T.HemisphereLight(0xa7caff, 0xd7e4ff, 1.94))
      const target = new T.RenderTarget(128, 128)
      async function paint(roughness, metalness, wet, immersion) {
        const mat = new T.MeshStandardNodeMaterial({
          color: metalness > 0.5 ? 0xc0c8d4 : 0x6a4a38,
          roughness,
          metalness,
        })
        applyToyReflection(mat, uniforms.toySky, null, { wet, immersion })
        const mesh = new T.Mesh(new T.SphereGeometry(0.28, 48, 32), mat)
        mesh.position.set(0, 0.2, 0)
        scene.add(mesh)
        renderer.setRenderTarget(target)
        renderer.render(scene, camera)
        renderer.setRenderTarget(null)
        scene.remove(mesh)
        mat.dispose()
        mesh.geometry.dispose()
        const buffer = await renderer.readRenderTargetPixelsAsync(target, 0, 0, 128, 128)
        return buffer.reduce((sum, byte, i) => sum + (i % 4 === 3 ? 0 : byte), 0)
      }
      return {
        dryDielectric: await paint(0.55, 0, 0, 0),
        wetDielectric: await paint(0.55, 0, 1, 0),
        dryMetal: await paint(0.12, 1, 0, 0),
        immersed: await paint(0.55, 0, 0, 1),
        etaWater: ETA_WATER,
      }
    }),
  )
  assert.ok(dryDielectric > 0 && wetDielectric > 0 && dryMetal > 0 && immersed > 0)
  assert.notEqual(wetDielectric, dryDielectric)
  assert.notEqual(dryMetal, dryDielectric)
  assert.notEqual(immersed, dryDielectric)
})
