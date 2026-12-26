import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'

// Traced light enters lit shaders through three r188's `shadow` and
// `indirectDiffuse` contexts. Check in a real shader that each part does what
// it says, for the key light only, and that the rest is left alone.
test('Traced sun, sky and bounce reach lit opaque materials through the r188 contexts', async (t) => {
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
  const result = await page.evaluate(async () => (await import('/test/traced-light-context.page.js')).run())
  const near = (a, b, what) => assert.ok(Math.abs(a - b) <= 0.02 * Math.max(b, 0.1), `${what}: ${a} vs ${b}`)
  for (const [k, r] of Object.entries(result.lit)) {
    near(r.blank, r.off, k + ' with weight 0 is unchanged')
    near(r.sun, r.sunOff * 0.25, k + ' far sun is scaled by the trace')
    near(r.sunNear, r.sunOff, k + ' inside the cascades the shadow maps own the sun')
    near(r.lamp, r.lampOff, k + ' the other light keeps its light')
    near(r.sky, r.skyOff * 0.5, k + ' sky light is scaled by what the chart sees, not lifted by albedo')
    assert.ok(r.bounce > 0.05, k + ' gets bounced light: ' + r.bounce)
    // multiBounceAO(0.25) at its albedo cap of 0.6.
    near(r.bounceAO, r.bounce * 0.46, k + ' bounce keeps the screen AO contact shade')
  }
  const s = result.stadium
  const sky = (128 / 255) * 0.5 / Math.PI
  near(s.sky, sky, 'sky only')
  near(s.full, sky * 1.85 + (64 / 255) * 0.85 * 0.5 / Math.PI, 'sky and ground counted once')
  near(s.black, 0, 'black paint cannot emit snow light')
  near(s.grazing, sky * 1.85, 'a grazing key contributes no bounce on level snow')
  near(s.blocked, s.grazing, 'a blocked snow patch contributes no reflected sun')
  const open = (1.85 + 0.85) * 0.5 / Math.PI
  near(s.outside, open, 'a clamped texel cannot cast a shadow outside the chart')
  near(s.blank, open, 'a new chart starts at open ground')
  near(s.edge, (open + s.blocked) / 2, 'the snow and sky share the edge fade')
  near(s.inside, s.blocked, 'moving the window back restores shade')
  near(s.dark, 0, 'no baked sky leaks into darkness')
  for (const [k, r] of Object.entries(result.other)) near(r.on, r.off, k + ' is left alone')
})
