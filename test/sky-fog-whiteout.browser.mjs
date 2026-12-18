// Prove clear-day FogExp2 no longer replaces the sky dome with haze colour.
// Run with: node --test test/sky-fog-whiteout.browser.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'

function luma([r, g, b]) {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function dist(a, b) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
}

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

    // Aim high enough that a painted clear sky is distinctly blue vs FogExp2 haze
    // (near-horizon samples can legitimately sit close to haze colour).
    const camera = new T.PerspectiveCamera(60, 1, 0.1, 20000)
    camera.position.set(0, 0, 0)
    camera.lookAt(0, 1, -0.35)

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

  // Reject a blank/black clear render (would otherwise look "far from haze").
  assert.ok(
    luma(result.clear) > 40,
    `fog=false sky must paint (luma=${luma(result.clear).toFixed(1)})`,
  )

  const fogDist = dist(result.fogged, result.haze)
  const clearDist = dist(result.clear, result.haze)
  const clearVsFogged = dist(result.clear, result.fogged)

  assert.ok(fogDist < 40, `fog=true should near haze colour (dist=${fogDist.toFixed(1)})`)
  // Relative: fogged should match haze more closely than the fog-off sky does,
  // and the two samples must actually diverge (whiteout vs painted dome).
  assert.ok(clearDist > fogDist, 'clear sky should be farther from haze than fogged sky')
  assert.ok(
    clearVsFogged > 20,
    `fog off vs on should differ (dist=${clearVsFogged.toFixed(1)})`,
  )
})
