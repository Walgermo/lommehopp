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

async function skyProbe(t) {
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

  return { page, errors }
}

test('Sky dome with fog=false keeps colour under FogExp2; fog=true whitewashes', async (t) => {
  const { page, errors } = await skyProbe(t)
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

test('Snøvær preserves rock and snow contrast across the horizon', async (t) => {
  const { page, errors } = await skyProbe(t)
  for (const backend of ['webgpu', 'webgl']) {
    const result = await page.evaluate(async (backend) => {
      const T = await import('/node_modules/three/build/three.webgpu.js')
      const { makeSky } = await import('/src/sky.js')
      const { skies } = await import('/src/graphics.js')
      const { horizon } = await import('/src/alpine.js')
      const renderer = new T.WebGPURenderer({ forceWebGL: backend === 'webgl' })
      const { calderaReady } = await import('/src/gpu/caldera.js')
      await Promise.all([renderer.init(), calderaReady('basalt')])
      const camera = new T.PerspectiveCamera(50, 2, 0.08, 5700)
      camera.lookAt(0, -0.12, -1)
      const target = new T.RenderTarget(256, 128)
      const { uniforms } = makeSky(renderer)
      const { cloud, dusk, snow } = skies.sno
      uniforms.weather.value.set(cloud, dusk, snow)
      const ranges = {}
      for (const alpine of [false, true]) {
        const scene = new T.Scene()
        const dome = horizon(scene, true, uniforms, alpine)
        // Exclude water, sky and clear pixels so only the terrain can supply contrast.
        if (alpine) dome.userData.fjord.visible = false
        renderer.setRenderTarget(target)
        renderer.render(scene, camera)
        renderer.setRenderTarget(null)
        const data = await renderer.readRenderTargetPixelsAsync(target, 0, 0, 256, 128)
        const green = data.filter((v, i) => i % 4 === 1 && v > 0).sort()
        ranges[alpine ? 'coast' : 'summits'] =
          green[Math.floor(green.length * 0.9)] - green[Math.floor(green.length * 0.1)]
      }
      const gpu = !!renderer.backend.isWebGPUBackend
      target.dispose()
      renderer.dispose()
      return { gpu, ranges }
    }, backend)
    assert.deepEqual(errors, [])
    assert.equal(result.gpu, backend === 'webgpu')
    // The old 95% white blend left just 4–6 levels between the 10th and 90th percentiles.
    for (const [name, range] of Object.entries(result.ranges))
      assert.ok(range > 25, `${backend} ${name} has only ${range} levels of contrast in Snøvær`)
  }
})

test('Turning the park, camera and light together preserves summit lighting', async (t) => {
  const { page, errors } = await skyProbe(t)
  for (const backend of ['webgpu', 'webgl']) {
    const result = await page.evaluate(async (backend) => {
      const T = await import('/node_modules/three/build/three.webgpu.js')
      const { makeSky } = await import('/src/sky.js')
      const { horizon } = await import('/src/alpine.js')
      const { calderaReady } = await import('/src/gpu/caldera.js')
      const renderer = new T.WebGPURenderer({ forceWebGL: backend === 'webgl' })
      await Promise.all([renderer.init(), calderaReady('basalt')])
      const target = new T.RenderTarget(256, 128)
      const scene = new T.Scene()
      const camera = new T.PerspectiveCamera(43, 2, 0.07, 5700)
      const sky = makeSky(renderer)
      const dome = horizon(scene, true, sky.uniforms, false, true)
      const up = new T.Vector3(0, 1, 0)
      async function frame(yaw, lightYaw) {
        sky.setLighting({ direction: new T.Vector3(0.76, 0.52, -0.36), yaw: lightYaw })
        dome.rotation.y = yaw
        camera.position.set(12, 0, 0).applyAxisAngle(up, yaw)
        camera.lookAt(new T.Vector3(12, -0.12, -1).applyAxisAngle(up, yaw))
        renderer.setRenderTarget(target)
        renderer.render(scene, camera)
        renderer.setRenderTarget(null)
        return renderer.readRenderTargetPixelsAsync(target, 0, 0, 256, 128)
      }
      const reference = await frame(0, 0)
      const changed = (data) => data.filter((v, i) => i % 4 === 0 && Math.abs(v - reference[i]) > 8).length
      const together = changed(await frame(1.66, 1.66))
      const apart = changed(await frame(1.66, 0))
      const gpu = !!renderer.backend.isWebGPUBackend
      sky.dispose()
      target.dispose()
      renderer.dispose()
      return { gpu, together, apart }
    }, backend)
    assert.deepEqual(errors, [])
    assert.equal(result.gpu, backend === 'webgpu')
    t.diagnostic(`${backend} changed pixels under rigid yaw ${result.together}, under relighting ${result.apart}`)
    // Allow small differences at silhouettes and in the procedural grain.
    assert.ok(result.together < 300, `${backend} changed ${result.together} pixels under rigid yaw`)
    assert.ok(result.apart > 1000, `${backend} changed only ${result.apart} pixels under relighting`)
  }
})
