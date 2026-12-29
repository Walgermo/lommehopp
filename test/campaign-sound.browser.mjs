import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'

test('Campaign foley follows movement, cancels delayed hits and reuses the listener', async (t) => {
  const server = await createServer({
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { host: '127.0.0.1', port: 0, hmr: false },
  })
  t.after(() => server.close())
  await server.listen()
  const browser = await chromium.launch({ channel: 'chrome' })
  t.after(() => browser.close())
  const page = await browser.newPage({ reducedMotion: 'no-preference' })
  await page.route('**/probe', (r) => r.fulfill({ contentType: 'text/html', body: '<body></body>' }))
  await page.goto(server.resolvedUrls.local[0] + 'probe')
  const mixes = await page.evaluate(async () => {
    const { campaignSound } = await import('/src/campaign/sound.js')
    const rate = 48000
    const mixes = []
    for (const id of ['rounds', 'kite', 'channel', 'fjord']) {
      const ctx = new OfflineAudioContext(2, rate * 5, rate)
      const fx = campaignSound(id)
      const run = { section: 0, v: 1, vx: 0, drift: 0, lift: 0, vy: 0, bank: 0 }
      const at = [0.43, 0.92, 1.28, 1.55, 1.67, 2.9, 3.48].map((s) => ctx.suspend(s))
      fx.start(ctx)
      if (id !== 'fjord') fx.move(run)
      const render = ctx.startRendering()
      await at[0]
      if (id !== 'fjord') fx.move({ ...run, v: id === 'rounds' ? 6.7 : 6, bank: 0.5, lift: 0.6 })
      await ctx.resume()
      await at[1]
      if (id === 'channel') fx.impact(5, -0.46)
      else if (id === 'rounds') fx.deliver(true)
      else fx.gate(true, 8, 8, true, 0)
      await ctx.resume()
      await at[2]
      fx.stop()
      fx.gate(true, 1, 8, true, 0)
      await ctx.resume()
      await at[3]
      fx.start(ctx)
      fx.finish(true, false)
      await ctx.resume()
      await at[4]
      fx.stop()
      await ctx.resume()
      await at[5]
      fx.start(ctx)
      fx.finish(false, false)
      await ctx.resume()
      await at[6]
      fx.finish(true, id !== 'fjord')
      await ctx.resume()
      const audio = await render
      const rms = (time, channel = 0, duration = 0.086) => {
        const data = audio.getChannelData(channel).subarray(rate * time, rate * (time + duration))
        return Math.sqrt(data.reduce((sum, v) => sum + v * v, 0) / data.length)
      }
      mixes.push({
        id,
        slow: rms(0.29),
        fast: rms(0.77),
        left: rms(0.92),
        right: rms(0.92, 1),
        stopped: rms(1.4),
        cleared: rms(1.73, 0, 1.12),
        retry: rms(2.91),
        stamp: rms(3.66),
        bell: rms(3.78),
        ferry: rms(4.49),
        peak: audio.getChannelData(0).reduce((m, v) => Math.max(Math.abs(v), m), 0),
      })
    }
    return mixes
  })
  for (const m of mixes) {
    const label = JSON.stringify(m)
    if (m.id !== 'fjord') assert.ok(m.fast > 2 * m.slow && m.fast > 0.002, label)
    if (m.id === 'channel') assert.ok(m.left > m.right * 1.2, label)
    assert.ok(m.left > 0.002 && m.peak < 0.7, label)
    assert.ok(m.stopped < 0.00001 && m.cleared < 0.00001, label)
    assert.ok(m.retry > 0.003 && m.stamp > 0.01 && m.bell > 0.007, label)
    assert.equal(m.ferry > 0.003, m.id === 'fjord', label)
  }
})
