// node --test test/forest.browser.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'

test('Tree clearance, lens cutouts, wind shadows and travelling pond cheers', async (t) => {
  const server = await createServer({
    configFile: false,
    resolve: { preserveSymlinks: true },
    optimizeDeps: { noDiscovery: true },
    server: { host: '127.0.0.1', port: 0, hmr: false },
  })
  t.after(() => server.close())
  await server.listen()
  const browser = await chromium.launch({ channel: 'chrome' })
  t.after(() => browser.close())
  for (const backend of ['webgpu', 'webgl']) {
    await t.test(backend, async (t) => {
      const page = await browser.newPage()
      t.after(() => page.close())
      const errors = []
      page.on('pageerror', (error) => errors.push(error.message))
      page.on('console', (msg) => {
        if (msg.type() === 'error' || /THREE\.TSL/.test(msg.text())) errors.push(msg.text())
      })
      await page.route('**/probe', (route) =>
        route.fulfill({ contentType: 'text/html', body: '<canvas></canvas>' }),
      )
      await page.goto(server.resolvedUrls.local[0] + 'probe')
      const result = await page.evaluate(async (backend) => {
        const T = await import('/node_modules/three/build/three.webgpu.js')
        const { vec4, positionView, uniform } = await import('/node_modules/three/build/three.tsl.js')
        const { forestKit } = await import('/src/forest.js')
        const { makeViewZTarget } = await import('/src/gpu/view-z-mrt.js')
        const renderer = new T.WebGPURenderer({
          forceWebGL: backend === 'webgl',
          antialias: false,
        })
        await renderer.init()
        if (backend === 'webgpu' && !renderer.backend.isWebGPUBackend) return null
        const scene = new T.Scene()
        const kit = forestKit(false, {})
        const size = 256
        const camera = new T.OrthographicCamera(-3, 3, 3, -3, 0.1, 80)
        const target = new T.RenderTarget(size, size)
        // Colour and packed view-Z from the same draw (lens MRT).
        const depth = makeViewZTarget({ colour: 'forestColour', viewZ: 'forestViewZ' })
        depth.target.setSize(size, size)
        const canopy = new T.InstancedMesh(kit.fir(false), kit.leaves, 1)
        const trunk = new T.InstancedMesh(kit.trunk, kit.wood, 1)
        const matrix = new T.Matrix4().makeScale(10, 10, 10)
        for (const part of [trunk, canopy]) part.setMatrixAt(0, matrix)
        scene.add(new T.AmbientLight(0xffffff, 3), canopy, trunk)
        camera.position.set(0, 4.5, 8)
        renderer.setRenderTarget(target)
        async function capture(packed = false) {
          // Three updates the shadow map at most once per camera per frame.
          if (renderer.shadowMap.enabled) await new Promise(requestAnimationFrame)
          if (packed) {
            depth.render(renderer, scene, camera)
            const pixels = await renderer.readRenderTargetPixelsAsync(depth.target, 0, 0, size, size, 1)
            renderer.setRenderTarget(target)
            return pixels
          }
          renderer.render(scene, camera)
          return renderer.readRenderTargetPixelsAsync(target, 0, 0, size, size)
        }
        kit.clearance.value = 1
        const open = await capture()
        kit.time.value = 3.6
        const bent = await capture()
        kit.clearance.value = 10
        const clear = await capture()
        const viewZ = await capture(true)
        let occluded = 0,
          remaining = 0,
          moving = 0,
          mismatch = 0
        for (let i = 0; i < size * size; i++) {
          const j = i * 4
          if (Math.abs(open[j] - bent[j]) > 8) moving++
          const hit = Math.max(clear[j], clear[j + 1], clear[j + 2]) > 0
          if (hit !== viewZ[j] > 0) mismatch++
          if (Math.abs((i % size) - 128) < 16 && Math.abs(Math.floor(i / size) - 128) < 16) {
            if (bent[j] > 0) occluded++
            if (clear[j] > 0) remaining++
          }
        }
        // Project the same tree onto a white panel. Make the tree invisible
        // only in the beauty pass so we can inspect the shadow independently.
        const panel = new T.Mesh(new T.PlaneGeometry(8, 8), new T.MeshLambertNodeMaterial())
        panel.position.set(0, 4.5, -5)
        panel.receiveShadow = true
        const sun = new T.DirectionalLight(0xffffff, 3)
        sun.position.copy(camera.position)
        sun.target.position.set(0, 4.5, 0)
        sun.castShadow = true
        sun.shadow.mapSize.set(size, size)
        Object.assign(sun.shadow.camera, {
          left: -3,
          right: 3,
          top: 3,
          bottom: -3,
          near: 0.1,
          far: 30,
        })
        sun.shadow.camera.updateProjectionMatrix()
        renderer.shadowMap.enabled = true
        renderer.shadowMap.type = T.PCFShadowMap
        for (const part of [canopy, trunk]) {
          part.castShadow = true
          part.material.colorWrite = part.material.depthWrite = false
          part.material.needsUpdate = true
        }
        scene.clear()
        scene.add(panel, sun, sun.target, canopy, trunk)
        const shadow = await capture()
        kit.clearance.value = 1
        const uncut = await capture()
        kit.time.value = 0
        const rest = await capture()
        const changes = (a, b) => {
          let count = 0
          for (let j = 0; j < a.length; j += 4) if (Math.abs(a[j] - b[j]) > 8) count++
          return count
        }
        const shadowFaded = changes(shadow, uncut)
        const shadowMoved = changes(shadow, rest)

        scene.clear()
        renderer.shadowMap.enabled = false
        scene.add(new T.AmbientLight(0xffffff, 3))
        // Rush tracks a rider away from frame centre. Reuse a panel halfway
        // to the rider, then move it behind so it must stay opaque.
        const { clearSightline } = await import('/src/rush/world-props.js')
        const rider = uniform(new T.Vector3(3, 4.5, 0))
        clearSightline(panel.material, rider)
        panel.position.z = 4
        scene.add(panel)
        const right = await capture()
        rider.value.x = -3
        const left = await capture()
        panel.position.z = -4
        const behind = await capture()
        const rush = [right, left, behind].map((frame) =>
          [64, 192].map((x) => frame[(128 * size + x) * 4] > 0),
        )
        scene.remove(panel)

        // Hold the camera on one stand and isolate its instanced spectators.
        const { createArena } = await import('/src/pond/arena.js')
        const reduced = { matches: false }
        const arena = createArena(scene, {
          mobile: false,
          tier: 1,
          reduced,
          sky: { uniforms: { toySky: { snowNormal: uniform(new T.Vector3(0, 1, 0)) } } },
        })
        camera.position.set(0, 3, -89)
        camera.lookAt(-15, 3, -89)
        const crowdFrame = async (s, time, results = [], crashAt = 0) => {
          arena.update({ s, x: 0, tick: Math.round(time * 120), results, crashAt }, time)
          scene.traverse((m) => {
            if (m.isMesh) m.visible = m.isInstancedMesh === true && m.geometry.type === 'SphereGeometry'
          })
          return capture()
        }
        const crowd = await crowdFrame(89, 0)
        const cheerFrame = await crowdFrame(89, 0.32)
        const cheering = changes(crowd, cheerFrame)
        const impact = changes(cheerFrame, await crowdFrame(89, 0.32, [], 1))
        // This stand is 20 units beyond the first gate. The wave from
        // a centred crossing reaches it a little later than the front row.
        const gate = (hit, center, time = 4.5) => crowdFrame(79, time, [{ hit, center, tick: 480 }])
        const miss = await gate(false, false)
        const ordinary = changes(miss, await gate(true, false))
        const centered = await gate(true, true)
        const raised = changes(miss, centered)
        const early = changes(await gate(true, true, 4.1), await gate(false, false, 4.1))
        arena.reset()
        const replay = changes(centered, await gate(true, true))
        camera.position.z = -83
        const nearby = changes(await gate(false, false), await gate(true, false))
        reduced.matches = true
        const still = changes(await crowdFrame(89, 0.32), await gate(true, true))
        const calm = changes(await crowdFrame(89, 0.32), await crowdFrame(89, 0.32, [], 1))
        // Keep the first pair centred in the dark. Only its two collars
        // should change as the skier crosses and rewinds the gate.
        const { GATES } = await import('/src/pond/physics.js')
        const first = GATES[0]
        scene.traverse((m) => {
          if (m.isMesh) m.visible = m.name === 'pondBuoys'
          if (m.isLight) m.intensity = 0
        })
        camera.position.set(first.x, 0.5, -first.s + 4)
        camera.lookAt(first.x, 0.5, -first.s)
        arena.reset()
        // Settle the new material and camera before the pixel comparison.
        await capture()
        const lit = await capture()
        arena.updateBuoys(undefined, 1)
        const passed = await capture()
        const collars = [0, 0]
        for (let i = 0; i < lit.length; i += 4) {
          if (lit[i + 1] > passed[i + 1] + 80) collars[(i / 4) % size >= size / 2 ? 1 : 0]++
        }
        arena.reset()
        await capture()
        const rewind = changes(lit, await capture())
        arena.dispose()
        depth.dispose()
        target.dispose()
        renderer.dispose()
        return {
          collars,
          rewind,
          occluded,
          remaining,
          moving,
          mismatch,
          shadowFaded,
          shadowMoved,
          rush,
          cheering,
          impact,
          calm,
          ordinary,
          raised,
          early,
          replay,
          nearby,
          still,
        }
      }, backend)
      if (!result) return t.skip('No native WebGPU adapter')
      assert.deepEqual(errors, [])
      const stats = JSON.stringify(result)
      t.diagnostic(stats)
      assert.ok(result.collars.every((n) => n > 40) && result.rewind === 0, stats)
      assert.ok(result.occluded > 500 && result.remaining < 10, stats)
      assert.ok(result.moving > 100, stats)
      assert.ok(result.mismatch < 100, stats)
      assert.ok(result.shadowFaded === 0 && result.shadowMoved > 100, stats)
      assert.deepEqual(result.rush, [
        [true, false],
        [false, true],
        [true, true],
      ])
      assert.ok(result.cheering > 1000 && result.still === 0, stats)
      assert.ok(result.impact > 1000 && result.calm === 0, stats)
      assert.ok(result.nearby > 1000 && result.raised > 1000 && result.ordinary < 100, stats)
      assert.equal(result.early + result.replay, 0, stats)
    })
  }
})
