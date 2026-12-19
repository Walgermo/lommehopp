// Run with node --test test/renderer-recovery.browser.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'

test('renderer startup and device recovery', async (t) => {
  const server = await createServer({
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { host: '127.0.0.1', port: 0, hmr: false },
  })
  t.after(() => server.close())
  await server.listen()
  const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] })
  t.after(() => browser.close())
  for (const mode of ['bad-paint', 'webgpu', 'webgl']) {
    await t.test(mode, async (t) => {
      const page = await browser.newPage()
      t.after(() => page.close())
      const errors = []
      page.on('pageerror', (error) => errors.push(error.message))
      await page.route('**/probe*', (route) => route.fulfill({
        contentType: 'text/html',
        body: '<canvas id="view"></canvas>',
      }))
      const url = server.resolvedUrls.local[0] + 'probe?vaer=sol&renderer=' + (mode === 'webgl' ? 'webgl' : 'auto') + '#test'
      await page.goto(url)
      const result = await page.evaluate(async (mode) => {
        const { createGameRenderer } = await import('/src/gpu/renderer.js')
        const { webgpuUsable, preferWebGPU } = await import('/src/gpu/detect.js')
        if (mode !== 'webgl' && !(await webgpuUsable())) return null
        const T = await import('/node_modules/three/build/three.webgpu.js')
        const read = T.WebGPURenderer.prototype.readRenderTargetPixelsAsync
        let reads = 0
        T.WebGPURenderer.prototype.readRenderTargetPixelsAsync = async function (...args) {
          const pixel = await read.apply(this, args)
          reads++
          if (mode === 'bad-paint') pixel.fill(0)
          return pixel
        }
        const canvas = document.getElementById('view')
        const { renderer, backend } = await createGameRenderer(canvas)
        renderer.clear()
        renderer.clear()
        if (mode === 'bad-paint') {
          const auto = await preferWebGPU()
          history.replaceState(null, '', '?renderer=webgpu')
          return { backend, reads, auto, forced: await preferWebGPU() }
        }
        canvas.addEventListener('rendererlost', () => { canvas.dataset.paused = '1' })
        if (mode === 'webgpu') renderer.onDeviceLost({ api: 'WebGPU', message: 'Simulated loss' })
        else renderer.getContext().getExtension('WEBGL_lose_context').loseContext()
        return { backend, reads }
      }, mode)
      if (!result) return t.skip('Hardware WebGPU unavailable')
      if (mode === 'bad-paint') {
        assert.deepEqual(result, { backend: 'webgl', reads: 1, auto: false, forced: true })
      } else {
        assert.deepEqual(result, { backend: mode, reads: mode === 'webgpu' ? 1 : 0 })
        await page.waitForSelector('#rendererRecovery[open]')
        assert.equal(await page.getAttribute('#view', 'data-paused'), '1')
        assert.equal(page.url(), url)
        await Promise.all([page.waitForEvent('framenavigated'), page.click('#rendererRecovery .primary')])
        assert.equal(page.url(), url.replace('renderer=auto', 'renderer=webgl'))
      }
      assert.deepEqual(errors, [])
    })
  }
})
