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
  const [day, night, floodlit, slope, reset] = await withProbe(t, (page) =>
    page.evaluate(async () => {
      const T = await import('/node_modules/three/build/three.webgpu.js')
      const { makeSky } = await import('/src/sky.js')
      const { createJumper } = await import('/src/jumper.js')
      const { skies } = await import('/src/graphics.js')
      const renderer = new T.WebGPURenderer({ forceWebGL: true })
      await renderer.init()
      const scene = new T.Scene()
      const camera = new T.PerspectiveCamera(37, 1, 0.05, 100)
      camera.position.set(2.12, 1.39, -2.1)
      camera.lookAt(0, 0.76, -0.37)
      const { uniforms, setLighting } = makeSky(renderer)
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
      setLighting({ night: true })
      uniforms.toySky.capture()
      const night = await sample()
      setLighting({ night: true, preset: skies.natt })
      const floodlit = await sample()
      setLighting({ night: true })
      uniforms.toySky.snowNormal.value.set(0, 1, -0.8).normalize()
      const slope = await sample()
      uniforms.toySky.snowNormal.value.set(0, 1, 0)
      setLighting()
      uniforms.toySky.capture()
      return [day, night, floodlit, slope, await sample()]
    }),
  )
  assert.ok(day > night && night > 0)
  assert.ok(floodlit > night, 'low ambient light should activate the rider fill')
  assert.notEqual(slope, night)
  assert.equal(reset, day)
})

test('Iris wet / metal / immersion diverge under fixed lights (optics imports)', async (t) => {
  const { dryDielectric, wetDielectric, dryMetal, immersed, batched, scalar, mould, print, railPrint } = await withProbe(t, (page) =>
    page.evaluate(async () => {
      const T = await import('/node_modules/three/build/three.webgpu.js')
      const { makeSky } = await import('/src/sky.js')
      const { applyToyReflection, applyRiderReflection } = await import('/src/toy-reflection.js')
      const { float } = await import('/node_modules/three/build/three.tsl.js')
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
      async function paint(roughness, metalness, wet, immersion, rider = null) {
        const mat = new T.MeshStandardNodeMaterial({
          color: metalness > 0.5 ? 0xc0c8d4 : 0x6a4a38,
          roughness,
          metalness,
        })
        if (rider === 'print') {
          // A white texel keeps the albedo identical. Only the print's
          // exemption from the second plastic lobe should change.
          mat.map = new T.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1)
          mat.map.needsUpdate = true
        }
        if (rider === 'batched') {
          mat.roughnessNode = float(roughness)
          mat.metalnessNode = float(metalness)
          mat.roughness = 1
          mat.metalness = 0
        }
        if (rider) applyRiderReflection(mat, uniforms.toySky)
        else applyToyReflection(mat, uniforms.toySky, null, { wet, immersion })
        const mesh = new T.Mesh(new T.SphereGeometry(0.28, 48, 32), mat)
        mesh.position.set(0, 0.2, 0)
        scene.add(mesh)
        renderer.setRenderTarget(target)
        renderer.render(scene, camera)
        renderer.setRenderTarget(null)
        scene.remove(mesh)
        mat.map?.dispose()
        mat.dispose()
        mesh.geometry.dispose()
        const buffer = await renderer.readRenderTargetPixelsAsync(target, 0, 0, 128, 128)
        // Linear RGB, excluding the empty (black) background. A white map
        // preserves projected area and all channels on this brown sphere.
        let sum = 0
        let samples = 0
        for (let i = 0; i < buffer.length; i += 4) {
          const rgb = buffer[i] + buffer[i + 1] + buffer[i + 2]
          if (rgb) {
            sum += rgb
            samples += 3
          }
        }
        return sum / samples
      }
      return {
        dryDielectric: await paint(0.55, 0, 0, 0),
        wetDielectric: await paint(0.55, 0, 1, 0),
        dryMetal: await paint(0.12, 1, 0, 0),
        immersed: await paint(0.55, 0, 0, 1),
        batched: await paint(0.21, 0.78, 0, 0, 'batched'),
        scalar: await paint(0.21, 0.78, 0, 0, 'scalar'),
        mould: await paint(0.38, 0, 0, 0, 'scalar'),
        print: await paint(0.38, 0, 0, 0, 'print'),
        railPrint: await paint(0.21, 0.78, 0, 0, 'print'),
        etaWater: ETA_WATER,
      }
    }),
  )
  assert.ok(dryDielectric > 0 && wetDielectric > 0 && dryMetal > 0 && immersed > 0)
  assert.notEqual(wetDielectric, dryDielectric)
  assert.notEqual(dryMetal, dryDielectric)
  assert.notEqual(immersed, dryDielectric)
  assert.ok(mould > print && mould - print < 6, 'the mould has a restrained extra sheen')
  assert.ok(scalar > railPrint, 'steel returns snow light along its grazing edge')
  assert.ok(Math.abs(batched - scalar) < scalar * 0.001, 'batched and standalone ski edges should match')
})

test('The pond reflects the active sky and scattering follows the course light', async (t) => {
  await withProbe(t, async (page) => {
    for (const backend of ['webgpu', 'webgl']) {
      const result = await page.evaluate(async (backend) => {
        const T = await import('/node_modules/three/build/three.webgpu.js')
        const { makeSky } = await import('/src/sky.js')
        const { skies } = await import('/src/graphics.js')
        const { createWater } = await import('/src/pond/water.js')
        const renderer = new T.WebGPURenderer({ forceWebGL: backend === 'webgl' })
        await renderer.init()
        const direction = new T.Vector3(0.05, 0.18, -0.982)
        const sky = makeSky(renderer, { direction })
        const { uniforms, setLighting } = sky
        const low = uniforms.scatterMap.value
        const park = { direction: new T.Vector3(0.76, 0.52, -0.36), yaw: 1.66 }
        const maps = new Set()
        for (let i = 0; i < 20; i++) {
          setLighting(i % 2 ? park : { direction, preset: skies.sno })
          maps.add(uniforms.scatterMap.value)
        }
        const high = uniforms.scatterMap.value
        const sameSun = uniforms.daylight.value.equals(uniforms.solar.value)
        const scene = new T.Scene()
        const camera = new T.PerspectiveCamera(36, 1, 0.07, 100)
        camera.position.set(0, 5, -60)
        camera.lookAt(0, 0, -68)
        const sun = new T.DirectionalLight()
        const target = new T.RenderTarget(64, 64)
        async function sample(night) {
          const preset = night ? skies.natt : skies.sol
          setLighting({ night, preset, direction })
          uniforms.toySky.capture()
          scene.fog = new T.FogExp2(preset.haze, 0.0033)
          sun.position.copy(uniforms.daylight.value)
          sun.intensity = preset.power
          const water = createWater(scene, { renderer, camera, sky, sun, tier: 0 })
          water.update({ x: 0, s: 42, tick: 0, phase: 'snow' }, 0)
          renderer.setRenderTarget(target)
          renderer.render(scene, camera)
          renderer.setRenderTarget(null)
          const pixels = await renderer.readRenderTargetPixelsAsync(target, 0, 0, 64, 64)
          water.dispose()
          return pixels.reduce((sum, v, i) => sum + (i % 4 === 1 ? v : 0), 0) / (64 * 64)
        }
        const day = await sample(false)
        const night = await sample(true)
        // Graze the still sheet toward the aurora above the far shore.
        camera.position.set(0, 1.4, -60)
        camera.lookAt(0, 0, -68)
        const water = createWater(scene, { renderer, camera, sky, sun, tier: 0 })
        async function still(tick) {
          water.update({ x: 0, s: 42, tick, phase: 'snow' }, tick / 120)
          renderer.setRenderTarget(target)
          renderer.render(scene, camera)
          renderer.setRenderTarget(null)
          return renderer.readRenderTargetPixelsAsync(target, 0, 0, 64, 64)
        }
        const first = await still(1)
        const later = await still(121)
        const stationary = first.every((v, i) => v === later[i])
        // In this linear target the blue sky is 18+ levels above green.
        // The broad curtain shifts it toward teal across multiple rows.
        let band = 0
        for (let i = 0; i < first.length; i += 4) {
          if (first[i + 1] > first[i] + 10 && first[i + 1] >= first[i + 2] - 17) band++
        }
        water.dispose()
        const gpu = !!renderer.backend.isWebGPUBackend
        target.dispose()
        sky.dispose()
        renderer.dispose()
        return {
          stationary, band, day, night, gpu, sameSun, count: maps.size,
          reused: low === uniforms.scatterMap.value && low !== high,
        }
      }, backend)
      assert.equal(result.gpu, backend === 'webgpu')
      assert.equal(result.stationary, true)
      assert.ok(result.band > 50, 'a soft green arc should reflect on the still pond')
      assert.equal(result.sameSun, true)
      assert.equal(result.count, 2)
      assert.equal(result.reused, true)
      assert.ok(result.night > 0 && result.day > result.night * 3, JSON.stringify(result))
    }
  })
})

test('Rolling the camera cannot move the frost on a stationary skier', async (t) => {
  const samples = await withProbe(t, (page) =>
    page.evaluate(async () => {
      const T = await import('/node_modules/three/build/three.webgpu.js')
      const { makeSky } = await import('/src/sky.js')
      const { createJumper } = await import('/src/jumper.js')
      const results = []
      for (const forceWebGL of [true, false]) {
        const renderer = new T.WebGPURenderer({ forceWebGL })
        await renderer.init()
        const rider = createJumper(makeSky(renderer).uniforms, { obstacles: [] })
        // Retain the real mould, contact attributes and albedo graph. Remove
        // direct lighting, the reflective coat and the printed overlays.
        rider.root.traverse((mesh) => {
          if (!mesh.isMesh) return
          if (!mesh.geometry.hasAttribute('pbr')) {
            mesh.visible = false
            return
          }
          const { positionNode, colorNode } = mesh.material
          mesh.material = new T.MeshBasicNodeMaterial()
          Object.assign(mesh.material, { positionNode, colorNode })
        })
        const scene = new T.Scene()
        scene.add(rider.root)
        const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10)
        camera.position.set(0, 0.73, 3)
        const n = 192
        const target = new T.RenderTarget(n, n)
        const blue = async (angle, load) => {
          camera.rotation.z = angle
          rider.snowContact({}, 1, null, 0, true, new T.Vector4().setScalar(load))
          renderer.setRenderTarget(target)
          renderer.render(scene, camera)
          const pixels = await renderer.readRenderTargetPixelsAsync(target, 0, 0, n, n)
          return pixels.filter((_, i) => i % 4 === 2).reduce((a, b) => a + b)
        }
        const dry = await blue(0, 0)
        const snowy = await blue(0, 0.8)
        const rolled = []
        const quarter = Math.PI / 2
        for (const angle of [quarter - 1e-5, quarter, quarter + 1e-5, quarter, quarter - 1e-5, 0]) {
          rolled.push(await blue(angle, 0.8))
        }
        results.push({ gpu: !!renderer.backend.isWebGPUBackend, dry, snowy, rolled })
        renderer.setRenderTarget(null)
        target.dispose()
        renderer.dispose()
      }
      return results
    }),
  )
  t.diagnostic(JSON.stringify(samples))
  for (const { dry, snowy, rolled } of samples) {
    assert.ok(snowy > dry + 5000, 'contact still deposits visible snow')
    for (const value of rolled) {
      assert.ok(Math.abs(snowy - value) < (snowy - dry) * 0.02, 'fixed deposit must survive camera roll')
    }
  }
})
