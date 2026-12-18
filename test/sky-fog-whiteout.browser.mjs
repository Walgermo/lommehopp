// Prove clear-day FogExp2 no longer replaces the sky dome with haze colour.
// Run with: node --test test/sky-fog-whiteout.browser.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'

test('Sky dome with fog=false keeps colour under FogExp2; fog=true whitewashes', async (t) => {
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
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/probe', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<canvas></canvas>' }),
  )
  await page.goto(server.resolvedUrls.local[0] + 'probe')

  const result = await page.evaluate(async () => {
    const T = await import('/node_modules/three/build/three.webgpu.js')
    const { makeSky } = await import('/src/sky.js')
    const { makeSkyDomeMaterial } = await import('/src/alpine-materials.js')
    const { uniform } = await import('/node_modules/three/build/three.tsl.js')

    const renderer = new T.WebGPURenderer({ forceWebGL: true, antialias: false })
    await renderer.init()
    const scene = new T.Scene()
    // Clear-day haze from graphics.js skies.sol
    const hazeHex = 0xb5cee8
    scene.fog = new T.FogExp2(hazeHex, 0.0098)
    scene.background = new T.Color(0x000000)

    const camera = new T.PerspectiveCamera(60, 1, 0.1, 20000)
    camera.position.set(0, 0, 0)
    camera.lookAt(0, 0.2, -1)

    const { uniforms } = makeSky(renderer)
    const seconds = uniform(0)
    const mat = makeSkyDomeMaterial(uniforms, seconds)
    const sky = new T.Mesh(new T.SphereGeometry(5350, 32, 16), mat)
    sky.material.side = T.BackSide
    scene.add(sky)

    const target = new T.RenderTarget(64, 64)
    async function meanRgb() {
      renderer.setRenderTarget(target)
      renderer.render(scene, camera)
      renderer.setRenderTarget(null)
      const buf = await renderer.readRenderTargetPixelsAsync(target, 0, 0, 64, 64)
      let r = 0,
        g = 0,
        b = 0,
        n = 0
      for (let i = 0; i < buf.length; i += 4) {
        r += buf[i]
        g += buf[i + 1]
        b += buf[i + 2]
        n++
      }
      return [r / n, g / n, b / n]
    }

    const fogOffByDefault = mat.fog === false
    const clearSample = await meanRgb()

    mat.fog = true
    mat.needsUpdate = true
    const foggedSample = await meanRgb()

    const hazeColor = new T.Color(hazeHex)
    return {
      fogged: foggedSample,
      clear: clearSample,
      haze: [hazeColor.r * 255, hazeColor.g * 255, hazeColor.b * 255],
      fogOffByDefault,
    }
  })

  assert.deepEqual(errors, [])
  assert.equal(result.fogOffByDefault, true)

  const fogDist = Math.hypot(
    result.fogged[0] - result.haze[0],
    result.fogged[1] - result.haze[1],
    result.fogged[2] - result.haze[2],
  )
  const clearDist = Math.hypot(
    result.clear[0] - result.haze[0],
    result.clear[1] - result.haze[1],
    result.clear[2] - result.haze[2],
  )
  assert.ok(fogDist < 40, `fog=true should near haze colour (dist=${fogDist.toFixed(1)})`)
  assert.ok(clearDist > 25, `fog=false should differ from haze (dist=${clearDist.toFixed(1)})`)
  assert.ok(clearDist > fogDist, 'clear sky should be farther from haze than fogged sky')
})
