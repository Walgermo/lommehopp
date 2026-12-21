import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'

// three r188 removed the `getAO` context hook. Screen AO now rides in the
// renderer's `ao` context (ScreenAOContextNode). Check in a real shader that
// it darkens lit, opaque, depth-writing materials and leaves the rest alone.
test('Screen AO reaches lit opaque materials through the r188 ao context', async (t) => {
  const server = await createServer({
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { host: '127.0.0.1', port: 0, hmr: false },
  })
  t.after(() => server.close())
  await server.listen()
  const browser = await chromium.launch({
    channel: 'chrome',
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  })
  t.after(() => browser.close())
  const page = await browser.newPage()
  await page.route('**/probe', (r) => r.fulfill({ contentType: 'text/html', body: '<canvas></canvas>' }))
  await page.goto(server.resolvedUrls.local[0] + 'probe')
  const result = await page.evaluate(async () => (await import('/test/screen-ao-context.page.js')).run())
  for (const k of ['standard', 'lambert']) {
    assert.ok(result.off[k] > 30, `${k} is lit: ${result.off[k]}`)
    assert.ok(result.on[k] < result.off[k] * 0.45, `${k} is darkened by AO: ${JSON.stringify(result)}`)
  }
  assert.equal(result.on.noDepthWrite, result.off.noDepthWrite, 'non depth-writing material keeps AO = 1')
  assert.equal(result.on.basic, result.off.basic, 'basic material keeps AO = 1')
  assert.equal(result.after, result.off.lambert, 'uninstall restores the previous context')
})
