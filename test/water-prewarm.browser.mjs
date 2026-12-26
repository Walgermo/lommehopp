// Run separately with node --test test/water-prewarm.browser.mjs.
// The warm-up shows hidden objects while it draws. Water must still stay out of
// the mirror and the capture it samples, or the GPU rejects those passes.
import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const REJECTED =
  /feedback loop|validation|writable usage|usage scope|invalid (commandbuffer|renderpass)|INVALID_OPERATION/i

test('warming up the water never draws it into its own reflection', async (t) => {
  const server = await createServer({
    configFile: false,
    resolve: { preserveSymlinks: true },
    optimizeDeps: { noDiscovery: true },
    define: { __RUSH_ENABLED__: 'true' },
    server: { host: '127.0.0.1', port: 0, hmr: false },
  })
  t.after(() => server.close())
  await server.listen()
  const browser = await chromium.launch({ channel: 'chrome' })
  t.after(() => browser.close())
  for (const backend of ['webgpu', 'webgl'])
    await t.test(backend, async (t) => {
      for (const mode of ['pond', 'rush'])
        await t.test(mode, async (t) => {
          const page = await browser.newPage({ viewport: { width: 480, height: 270 } })
          t.after(() => page.close())
          const errors = []
          page.on('pageerror', (e) => errors.push(e.message))
          page.on('console', (m) => {
            if (m.type() === 'error' || REJECTED.test(m.text())) errors.push(m.text())
          })
          await page.route('**/probe*', (r) =>
            r.fulfill({
              contentType: 'text/html',
              body: '<body style="margin:0"><canvas style="width:480px;height:270px;display:block"></canvas></body>',
            }),
          )
          await page.goto(server.resolvedUrls.local[0] + 'probe?grafikk=kvalitet&renderer=' + backend)
          const result = await page.evaluate(
            async ({ backend, mode }) => {
              const canvas = document.querySelector('canvas')
              let renderer, mirrors
              const rejected = []
              const listen = () =>
                renderer.backend.device?.addEventListener('uncapturederror', (e) =>
                  rejected.push(e.error.message),
                )
              const { planarMirrorStats } = await import('/src/gpu/planar-mirror.js')
              const { opaqueSceneStats } = await import('/src/gpu/screen-reflection.js')
              if (mode === 'pond') {
                const { makeView } = await import('/src/pond/view.js')
                const view = await makeView(canvas)
                renderer = view.host.renderer
                listen()
                await view.prewarm('classic')
                mirrors = planarMirrorStats.renders
              } else {
                const T = await import('/node_modules/three/build/three.webgpu.js')
                const { prewarm } = await import('/src/gpu/prewarm.js')
                const { createWater } = await import('/src/rush/water.js')
                renderer = new T.WebGPURenderer({ canvas, forceWebGL: backend === 'webgl' })
                await renderer.init()
                listen()
                renderer.setSize(480, 270)
                const scene = new T.Scene()
                scene.fog = new T.FogExp2(0xc1d3e8, 0.00146)
                const camera = new T.PerspectiveCamera(56, 16 / 9, 0.08, 6600)
                camera.position.set(0, 2, -1080)
                camera.lookAt(0, 0, -1060)
                const course = { length: 1050, iceEdge: () => 1051 }
                const water = createWater(scene, course, new T.Vector3(-0.84, 0.48, -0.62).normalize())
                const draw = (time) => {
                  water.update([], time, renderer, camera)
                  renderer.render(scene, camera)
                }
                await prewarm(renderer, { scenes: [scene], draws: [() => draw(0.2), () => draw(0.4)] })
                mirrors = planarMirrorStats.renders
              }
              // Errors arrive after the queue has run.
              await renderer.backend.device?.queue.onSubmittedWorkDone()
              const gl = renderer.backend.gl
              const glError = gl ? gl.getError() : 0
              await new Promise((resolve) => setTimeout(resolve, 200))
              return {
                webgpu: Boolean(renderer.backend.isWebGPUBackend),
                rejected,
                glError,
                mirrors,
                captures: opaqueSceneStats.captures,
                snapshots: opaqueSceneStats.snapshots,
              }
            },
            { backend, mode },
          )
          assert.equal(result.webgpu, backend === 'webgpu', 'the requested backend drew the frames')
          assert.ok(result.mirrors > 0, 'the warm-up drew the mirror')
          if (mode === 'pond') {
            assert.ok(result.captures > 0, 'the warm-up drew the opaque capture')
            assert.equal(result.snapshots, result.captures, 'the pond reused the native solids')
          }
          assert.deepEqual(result.rejected, [])
          assert.equal(result.glError, 0)
          assert.deepEqual(errors, [])
        })
    })
})
