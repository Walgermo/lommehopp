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
        const { makeOpaqueScenePass, makeFrameReflection } = await import('/src/gpu/screen-reflection.js')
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
        // Half-float bits -> number (readback returns the raw 16-bit words).
        const half = (h) => {
          const e = (h >> 10) & 31
          const m = h & 1023
          const v = e === 0 ? m * 2 ** -24 : (1 + m / 1024) * 2 ** (e - 15)
          return h & 32768 ? -v : v
        }
        const pass = makeOpaqueScenePass({ scene, getHide: () => [], getGuard: () => 0 })
        const bind = { colour: {}, depth: {}, viewProj: new T.Matrix4(), nearFar: new T.Vector2() }
        for (const order of [1, -1]) {
          ridge.renderOrder = order
          pass.capture(renderer, camera, bind)
          // Colour and view-Z come from one draw; view-Z is attachment 1.
          const target = pass.target
          if (bind.depth.value !== target.textures[1]) throw Error('view-Z not bound')
          formats.push(target.textures[1].type === T.HalfFloatType ? 'RGBA16F' : 'other')
          const pixels = await renderer.readRenderTargetPixelsAsync(target, 0, 32, 64, 1, 1)
          const value = (x) => (pixels instanceof Uint16Array ? half(pixels[x * 4]) : pixels[x * 4])
          rows.push([3, 12, 24, 38, 44, 60].map((x) => Math.round(value(x))))
        }
        pass.dispose()

        // A lens frame already contains the visible solids. Snapshot the
        // resolved colour and distance, change the occluder, then resize.
        const { makeViewZTarget, viewZSamples } = await import('/src/gpu/view-z-mrt.js')
        const lens = makeViewZTarget({
          colour: 'image',
          viewZ: 'distance',
          type: T.HalfFloatType,
          samples: viewZSamples(renderer, 4),
        })
        const copy = makeFrameReflection(lens.target, lens.viewZ)
        scene.clear()
        const marker = plane(1.6, 2, new T.MeshBasicMaterial({ color: 0xff0000 }))
        const pairs = []
        for (const n of [64, 96]) {
          marker.position.y = n === 64 ? 1 : -1
          lens.target.setSize(n, n)
          lens.render(renderer, scene, camera)
          copy.capture(renderer, camera, lens.target, lens.viewZ, bind)
          if (renderer.getRenderTarget() !== lens.target) throw Error('lens target lost')
          if (bind.depth.value !== copy.target.textures[1]) throw Error('wrong snapshot bound')
          renderer.setRenderTarget(null)
          const pixels = await renderer.readRenderTargetPixelsAsync(copy.target, 0, 0, n, n, 1)
          // Backend readback origins differ. Verify both halves and reversal.
          const sample = (y) => {
            const v = pixels[y * n + n / 2]
            return pixels instanceof Uint16Array ? half(v) : v
          }
          pairs.push([sample(n / 4), sample(3 * n / 4)])
        }
        copy.dispose()
        lens.dispose()
        const native = !!renderer.backend.isWebGPUBackend
        renderer.dispose()
        return { rows, native, formats, pairs }
      }, backend)
      assert.equal(result.native, backend === 'webgpu')
      assert.deepEqual(errors, [])
      assert.deepEqual(result.formats, ['RGBA16F', 'RGBA16F'])
      assert.deepEqual([...result.pairs[0]].sort(), [0, 2])
      assert.deepEqual(result.pairs[1], [...result.pairs[0]].reverse())
      // Sky, ridge, alpha hole, solid tree, sightline hole, sky.
      for (const row of result.rows) assert.deepEqual(row, [0, 8, 8, 2, 8, 0])
    })
  }
})
