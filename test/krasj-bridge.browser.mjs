import assert from 'node:assert/strict'
import test from 'node:test'
import { chromium } from 'playwright'
import { createServer } from 'vite'

test('Bekkejuvet chain keeps the follow lens under the deck on passage and reverse seek', async (t) => {
  const server = await createServer({
    configFile: false,
    define: { __RUSH_ENABLED__: 'false' },
    optimizeDeps: { noDiscovery: true },
    server: { host: '127.0.0.1', port: 0, hmr: false },
  })
  t.after(() => server.close())
  await server.listen()
  const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } })
  await page.route('**/probe?*', (route) => route.fulfill({
    contentType: 'text/html',
    body: '<body style="margin:0"><canvas style="width:100vw;height:100vh"></canvas></body>',
  }))
  await page.goto(server.resolvedUrls.local[0] + 'probe?renderer=webgl&grafikk=ytelse')
  const result = await page.evaluate(async () => {
    const { makeView } = await import('/src/krasj/view.js')
    const { advance, freshRun, replay } = await import('/src/krasj/run.js')
    const { HZ } = await import('/src/krasj/physics.js')
    const { height } = await import('/src/krasj/layout.js')
    const { BRIDGE } = await import('/src/krasj/landmarks.js')
    const view = await makeView(document.querySelector('canvas'))
    const run = freshRun()
    while (run.tick < 680) advance(run, run.tick >= 180 && run.tick < 324 ? 5 : 1)
    const film = replay(run, [[0, 1], [180, 5], [324, 1]], false)
    const underside = height(BRIDGE.s, BRIDGE.x) + 6.7 - 0.49 / 2
    function pose(tick) {
      const shot = film.seek(tick / HZ)
      view.draw(shot.frame, shot.time, 'replay', shot, null, null, true)
      return view.camera.position.toArray()
    }
    const poses = [625, 635, 640, 645, 650, 655, 660, 666].map(pose)
    const under = poses.filter(([x, , z]) => Math.abs(x - BRIDGE.x) < 11.4 && Math.abs(z + BRIDGE.s) < 1.65)
    return { poses, repeat: pose(640), gaps: under.map(([, y]) => underside - y) }
  })
  assert.deepEqual(result.repeat, result.poses[2])
  assert.ok(result.gaps.length > 0, 'eye passes under the span')
  assert.ok(Math.min(...result.gaps) > 1, 'eye clears the solid deck')
})
