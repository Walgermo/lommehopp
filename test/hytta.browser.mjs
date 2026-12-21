import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { PNG } from 'pngjs'
import { createServer } from 'vite'

test('Hytta renders both entries, every room and the hearth without shader errors', async (t) => {
  const server = await createServer({
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { host: '127.0.0.1', port: 0, hmr: false },
  })
  t.after(() => server.close())
  await server.listen()
  const browser = await chromium.launch({
    channel: 'chrome',
    args: ['--mute-audio', '--enable-unsafe-webgpu'],
  })
  t.after(() => browser.close())
  for (const backend of ['webgpu', 'webgl']) {
    await t.test(backend, async (t) => {
      const touch = backend === 'webgl'
      const page = await browser.newPage({
        viewport: touch ? { width: 390, height: 844 } : { width: 1280, height: 720 },
        hasTouch: touch,
        isMobile: touch,
        reducedMotion: touch ? 'reduce' : 'no-preference',
      })
      t.after(() => page.close())
      const errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      page.on('console', (msg) => {
        if (msg.type() === 'error' || /GL_INVALID|validation error/i.test(msg.text()))
          errors.push(msg.text().slice(0, 240))
      })
      await page.goto(server.resolvedUrls.local[0] + 'hytta.html?debug=1&renderer=' + backend)
      await page.waitForFunction(() => window.__GAME__?.ready)
      assert.equal(await page.evaluate(() => window.__GAME__.perf.backend), backend)
      const states = await page.evaluate(async () => {
        const g = window.__GAME__
        g.setPaused(true)
        const result = {}
        for (const name of g.scenes) {
          g.setScene(name)
          await new Promise(requestAnimationFrame)
          result[name] = { ...g.state, triangles: g.perf.render.triangles }
        }
        g.setScene('cascade')
        const counter = (id) => Number(document.getElementById(id).textContent.replace(/\D/g, ''))
        result.hud = [counter('score'), counter('broken'), counter('liveSecondary')]
        g.setScene('nordlys')
        return result
      })
      // A zero-alpha sky paints the CSS background on direct-to-canvas
      // renderers, even with correct triangles and no shader diagnostics.
      const { data, width, height } = PNG.sync.read(await page.screenshot())
      let green = 0
      for (let i = 0; i < width * height * 2; i += 4) {
        if (data[i + 1] > 110 && data[i + 1] > data[i] + 35 && data[i + 2] > 85) green++
      }
      assert.ok(green > width * height * 0.006, 'Northern lights missing above the skier')
      await page.evaluate(() => {
        window.__GAME__.setScene('ready')
        window.__GAME__.setPaused(false)
      })
      const { hud, ...rendered } = states
      assert.deepEqual(hud, [states.cascade.score, states.cascade.broken, states.cascade.secondary])
      for (const r of Object.values(rendered)) assert.ok(r.triangles > 10000)
      assert.ok(states.ready.s < -30)
      assert.equal(states.lip.launched, false)
      assert.ok(states.window.launched && states.window.speed > 23)
      assert.equal(states.impact.shot, touch ? 'chase' : 'impact')
      assert.equal(states.cascade.shot, touch ? 'chase' : 'wide')
      assert.equal(states.result.shot, touch ? 'chase' : 'finish')
      if (touch) assert.equal(states.impact.rate, 0.5)
      else assert.ok(states.impact.rate < 0.4)
      assert.equal(states.window.rate, touch ? 0.5 : 0.32)
      assert.ok(states.cascade.rate <= 0.5 && states.nordlys.rate <= 0.5)
      assert.equal(states.window.broken, 0)
      assert.equal(states.side.broken, 1)
      assert.equal(states.impact.platters, 1)
      assert.ok(states.feast.secondary > 10)
      assert.ok(states.cascade.broken > states.feast.broken)
      assert.equal(states.result.platters, 6)
      assert.ok(states.result.secondary >= 60)
      assert.ok(states.firebox.chimneyAt > 0)
      assert.equal(states.firebox.shot,'firebox')
      assert.equal(states.chimney.shot,'nordlys')
      assert.equal(states.nordlys.chimneyAt,states.firebox.chimneyAt)
      assert.equal(states.result.chimneyAt,0)
      assert.ok(states.result.done)
      assert.equal(await page.evaluate(() => localStorage.getItem('hytta.launch.best')), null)
      const press = (id) => (touch ? page.tap(id) : page.click(id))
      await press('#drop')
      await page.waitForFunction(() => window.__GAME__.state.s > 2)
      await press('#pause')
      const tick = await page.evaluate(() => window.__GAME__.state.tick)
      await page.waitForTimeout(100)
      assert.equal(await page.evaluate(() => window.__GAME__.state.tick), tick)
      await press('#resume')
      await page.waitForFunction((t) => window.__GAME__.state.tick > t, tick)
      // Flying debris breaks the TV on the banquet line without stopping play.
      await page.evaluate(() => __GAME__.setScene('cascade'))
      await page.waitForFunction(() => __GAME__.state.tvBroken)
      const debris = await page.evaluate(() => __GAME__.state)
      assert.equal(debris.signoff, null)
      assert.ok(debris.rate > 0)
      // Bring the left sofa into frame, then leave the set behind.
      await page.evaluate(() => window.__GAME__.setScene('lounge'))
      await page.waitForFunction(
        () => {
          const { tvPlaying, tvTime, s } = window.__GAME__.state
          return tvPlaying && tvTime > 0 && s < 32
        },
        null,
        { timeout: 5000 },
      )
      await press('#pause')
      assert.equal(await page.evaluate(() => window.__GAME__.state.tvPlaying), false)
      await press('#resume')
      await page.waitForFunction(() => window.__GAME__.state.tvPlaying)
      // The lounge route hits the TV directly. Let the whole sign-off play,
      // including pause/resume, then prove the same crash continues.
      await page.waitForFunction(() => {
        const r = __GAME__.state
        return r.signoff === 'programme' && r.tvTime > 8.8 && r.tvTime < 11.9
      })
      const held = await page.evaluate(() => __GAME__.state)
      await press('#pause')
      assert.equal(await page.evaluate(() => __GAME__.state.tvPlaying), false)
      await press('#resume')
      for (const stage of ['static', 'off']) {
        await page.waitForFunction((value) => __GAME__.state.signoff === value, stage)
        const frozen = await page.evaluate(() => __GAME__.state)
        assert.equal(frozen.tick, held.tick)
        assert.equal(frozen.score, held.score)
        assert.equal(frozen.tvPlaying, false)
      }
      await page.waitForFunction((tick) => __GAME__.state.tick > tick + 5, held.tick)
      assert.equal(await page.evaluate(() => __GAME__.state.signoff), null)
      await page.evaluate(() => window.__GAME__.setScene('finale'))
      assert.equal(await page.evaluate(() => window.__GAME__.state.tvPlaying), false)
      // Commit the high line, then try to change it after takeoff.
      await press('#reset')
      await page.keyboard.down('ArrowUp')
      await page.waitForFunction(() => window.__GAME__.state.angle > 12)
      await page.keyboard.press('KeyR')
      await page.waitForFunction(() => window.__GAME__.state.angle > 12 && window.__GAME__.state.s < -30)
      await page.keyboard.press('Escape')
      await page.keyboard.press('Escape')
      await page.waitForFunction(() => window.__GAME__.state.launched)
      await page.keyboard.up('ArrowUp')
      await page.keyboard.down('ArrowRight')
      await page.keyboard.down('ArrowDown')
      assert.equal(await page.locator('#paddles').isHidden(), true)
      await page.waitForFunction(() => window.__GAME__.state.s > 23)
      const high = await page.evaluate(() => window.__GAME__.state)
      assert.equal(high.angle, 22)
      assert.equal(high.x, 0)
      await page.keyboard.up('ArrowRight')
      await page.keyboard.up('ArrowDown')
      await page.keyboard.press('KeyR')
      await page.waitForFunction(() => window.__GAME__.state.s < -30)
      assert.equal(await page.evaluate(() => window.__GAME__.state.angle), 9)
      assert.deepEqual(errors, [])
    })
  }
})

test('Metal Max is opt-in, leaves normal saves alone and exits a test without a score', async (t) => {
  const server = await createServer({
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { host: '127.0.0.1', port: 0, hmr: false },
  })
  t.after(() => server.close())
  await server.listen()
  const browser = await chromium.launch({
    channel: 'chrome',
    args: ['--mute-audio', '--enable-unsafe-webgpu'],
  })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1152, height: 720 } })
  const errors = []
  const kits = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error' || /validation error|device lost/i.test(m.text()))
      errors.push(m.text().slice(0, 200))
  })
  page.on('request', (r) => {
    if (r.url().endsWith('/julestue.glb')) kits.push(r.url())
  })
  // Exercise the Mac menu on other WebGPU test hosts as well.
  await page.addInitScript(() => Object.defineProperty(navigator, 'platform', { value: 'MacIntel' }))
  const url = server.resolvedUrls.local[0] + 'hytta.html?debug=1&renderer='
  const ready = () => page.waitForFunction(() => window.__GAME__?.ready)
  await page.goto(url + 'webgl&grafikk=metal')
  await ready()
  assert.equal(await page.evaluate(() => __GAME__.state.targets), 278)
  assert.ok(await page.locator('#metal').isHidden())
  await page.goto(url + 'webgpu')
  await ready()
  assert.equal(await page.evaluate(() => __GAME__.state.targets), 278)
  assert.equal(kits.length, 0)
  await page.evaluate(() => localStorage.setItem('hytta.launch.best', '12345'))
  await page.click('#metal')
  await page.waitForURL('**/*grafikk=metal*')
  await ready()
  assert.equal(await page.evaluate(() => __GAME__.state.targets), 598)
  assert.equal(await page.locator('#view').getAttribute('data-graphics-tier'), 'metal')
  assert.equal(kits.length, 1)
  await page.click('#benchmark')
  await page.waitForFunction(() => __GAME__.state.phase === 'replay' && __GAME__.state.tick > 3)
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => __GAME__.state.phase === 'ready')
  assert.equal(await page.evaluate(() => localStorage.getItem('hytta.metal.best')), null)
  const records = () =>
    page.evaluate(() =>
      Object.keys(localStorage)
        .filter((key) => key.startsWith('hytta.benchmark.'))
        .map((k) => Number(localStorage.getItem(k))),
    )
  assert.deepEqual(await records(), [])
  await page.click('#benchmark')
  await page.waitForSelector('#benchmarkResult[open]', { timeout: 120000 })
  const laps = await page.evaluate(() => __GAME__.state.benchmark)
  assert.deepEqual(
    laps.map((r) => r.broken),
    [534, 534],
  )
  const points = 35 * (laps[0].fps + laps[1].fps) + 30 * Math.min(...laps.map((r) => r.lowest))
  assert.deepEqual(await records(), [points])
  assert.equal(await page.evaluate(() => localStorage.getItem('hytta.metal.best')), null)
  await page.click('#repeatBench')
  await page.waitForFunction(() => __GAME__.state.lap === 0)
  await page.keyboard.press('Escape')
  assert.deepEqual(await records(), [points])
  await page.reload()
  await ready()
  const best = () => page.locator('#benchmark strong').textContent()
  assert.equal((await best()).replace(/\D/g, ''), String(points))
  await page.setViewportSize({ width: 1050, height: 640 })
  await page.waitForFunction(() => document.querySelector('#benchmark strong').hidden)
  await page.evaluate(() => {
    __GAME__.setPaused(true)
    __GAME__.setScene('cascade')
  })
  assert.ok(await page.evaluate(() => __GAME__.state.broken > 40 && __GAME__.perf.render.triangles > 1000000))
  await page.evaluate(() => __GAME__.setScene('result'))
  assert.equal(await page.evaluate(() => __GAME__.state.broken), 430)
  await page.click('#metal')
  await page.waitForURL((u) => !u.searchParams.has('grafikk'))
  await ready()
  assert.equal(await page.evaluate(() => localStorage.getItem('hytta.launch.best')), '12345')
  assert.equal(await page.evaluate(() => __GAME__.state.targets), 278)
  assert.deepEqual(errors, [])
})

test('Extreme preserves the rider through the plume and keeps the fragment workload bounded', async (t) => {
  const server = await createServer({
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { host: '127.0.0.1', port: 0, hmr: false },
  })
  t.after(() => server.close())
  await server.listen()
  const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio', '--enable-unsafe-webgpu'] })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error' || /validation error|device lost/i.test(m.text())) errors.push(m.text().slice(0, 240))
  })
  await page.addInitScript(() => Object.defineProperty(navigator, 'platform', { value: 'MacIntel' }))
  await page.goto(server.resolvedUrls.local[0] + 'hytta.html?renderer=webgpu&grafikk=metal&stress=1&debug=1')
  await page.waitForFunction(() => window.__GAME__?.ready)
  assert.equal(await page.locator('#view').getAttribute('data-graphics-tier'), 'extreme')
  const stats = await page.evaluate(() => {
    const g = window.__GAME__
    g.setPaused(true)
    g.setScene('cascade')
    const { triangles } = g.perf.render
    g.setScene('chimney')
    return { triangles, score: g.state.score, shot: g.state.shot }
  })
  assert.equal(stats.shot, 'nordlys')
  assert.equal(stats.score, 25016)
  assert.ok(stats.triangles > 3000000 && stats.triangles < 13000000, String(stats.triangles))
  // At this exact replay tick the red suit must clear the plume's bright core.
  // Restrict the sample to the flight path, excluding HUD, flue and ember trails.
  const { data, width } = PNG.sync.read(await page.screenshot())
  let red = 0
  for (let y = 196; y < 268; y++) {
    for (let x = 576; x < 668; x++) {
      const i = 4 * (y * width + x)
      if (data[i] > data[i + 1] + 55 && data[i] > data[i + 2] + 38) red++
    }
  }
  assert.ok(red > 180, 'Rider obscured at chimney exit, visible red pixels ' + red)
  assert.deepEqual(errors, [])
})
