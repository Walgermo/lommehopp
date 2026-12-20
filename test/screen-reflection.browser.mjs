// Run separately with node --test test/screen-reflection.browser.mjs.
import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'

test('SSR stores the nearest visible surface in either draw order', async (t) => {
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
      const page = await browser.newPage()
      t.after(() => page.close())
      const errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text())
      })
      await page.route('**/probe', (r) => r.fulfill({ contentType: 'text/html', body: '<canvas></canvas>' }))
      await page.goto(server.resolvedUrls.local[0] + 'probe')
      const result = await page.evaluate(async (backend) => {
        const T = await import('/node_modules/three/build/three.webgpu.js')
        const { uv } = await import('/node_modules/three/build/three.tsl.js')
        const { makeOpaqueScenePass } = await import('/src/gpu/screen-reflection.js')
        const { probeViewZ } = await import('/src/gpu/view-z-target.js')
        const renderer = new T.WebGPURenderer({ forceWebGL: backend === 'webgl', antialias: false })
        await renderer.init()
        renderer.setSize(64, 64)
        const scene = new T.Scene()
        scene.background = new T.Color(0xffffff)
        const camera = new T.PerspectiveCamera(90, 1, 0.1, 100)
        const plane = (size, z, mat) => {
          const mesh = new T.Mesh(new T.PlaneGeometry(size, size), mat)
          mesh.position.z = -z
          scene.add(mesh)
          return mesh
        }
        // Back-facing double-sided ridge, a tree card and a non-occluding overlay.
        const ridge = plane(12, 8, new T.MeshBasicMaterial({ side: T.DoubleSide }))
        ridge.rotation.y = Math.PI
        const map = new T.DataTexture(new Uint8Array([255, 255, 255, 0, 255, 255, 255, 255]), 2, 1)
        map.needsUpdate = true
        const tree = new T.MeshBasicNodeMaterial({ map, alphaTest: 0.34 })
        tree.maskNode = uv().x.lessThan(0.75)
        plane(2, 2, tree)
        plane(2, 1, new T.MeshBasicMaterial({ transparent: true, depthWrite: false }))
        plane(2, 1, new T.MeshBasicMaterial()).rotation.y = Math.PI
        const rows = []
        const formats = []
        const previous = renderer.getRenderTarget()
        const read = renderer.readRenderTargetPixelsAsync
        for (const fail of [true, false]) {
          // Simulate a silently broken R32F capability on the first probe.
          renderer.readRenderTargetPixelsAsync = fail ? async () => new Uint8Array(4) : read
          await probeViewZ(renderer)
          renderer.readRenderTargetPixelsAsync = read
          if (renderer.getRenderTarget() !== previous) throw Error('probe leaked its target')
          const pass = makeOpaqueScenePass({ scene, getHide: () => [], getGuard: () => 0 })
          const bind = { depth: {}, viewProj: new T.Matrix4(), nearFar: new T.Vector2() }
          for (const order of [1, -1]) {
            ridge.renderOrder = order
            pass.capture(renderer, camera, bind)
            const target = bind.depth.value.renderTarget
            const red = target.texture.format === T.RedFormat
            formats.push(red ? 'R32F' : 'RGBA32F')
            const pixels = await renderer.readRenderTargetPixelsAsync(target, 0, 32, 64, 1)
            rows.push([3, 12, 24, 38, 44, 60].map((x) => Math.round(pixels[x * (red ? 1 : 4)])))
          }
          pass.dispose()
        }
        const native = !!renderer.backend.isWebGPUBackend
        renderer.dispose()
        return { rows, native, formats }
      }, backend)
      assert.equal(result.native, backend === 'webgpu')
      assert.deepEqual(errors, [])
      assert.deepEqual(result.formats, ['RGBA32F', 'RGBA32F', 'R32F', 'R32F'])
      // Sky, ridge, alpha hole, solid tree, sightline hole, sky.
      for (const row of result.rows) assert.deepEqual(row, [0, 8, 8, 2, 8, 0])
    })
  }
})
