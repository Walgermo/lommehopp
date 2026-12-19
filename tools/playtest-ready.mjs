// Browser harness: load a mode, wait for window.__GAME__.ready, print inspectable state.
// Not part of `npm test` — that path stays CPU-only. Run after `npm run build`:
//   npm run test:browser
import { chromium } from 'playwright'
import { createApp } from '../server.mjs'
import { once } from 'node:events'

export async function waitForGameReady(page, timeout = 45000) {
  await page.waitForFunction(() => window.__GAME__?.ready === true, null, { timeout })
  return page.evaluate(() => ({
    mode: window.__GAME__.mode,
    ready: window.__GAME__.ready,
    debug: window.__GAME__.debug,
    state: window.__GAME__.state,
    camera: window.__GAME__.camera,
    scenes: window.__GAME__.scenes,
  }))
}

async function withServer(run) {
  if (process.env.GAME_URL) return run(process.env.GAME_URL)
  const app = createApp({ dbPath: ':memory:', dist: process.env.GAME_DIST || 'dist' })
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
  const base = 'http://127.0.0.1:' + app.address().port + '/'
  try {
    return await run(base)
  } finally {
    app.close()
  }
}

export async function playtestReady(paths = ['/?grafikk=kvalitet&vaer=sol', '/vannsklie.html?grafikk=kvalitet&vaer=sol', '/triksparken.html?grafikk=kvalitet&vaer=sol', '/fjordrush.html?grafikk=kvalitet&vaer=sol']) {
  return withServer(async (base) => {
    const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] })
    const results = []
    try {
      for (const path of paths) {
        const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
        await page.addInitScript(() => {
          localStorage.sound = 'off'
          localStorage.music = 'off'
        })
        await page.goto(base.replace(/\/$/, '') + path, { waitUntil: 'domcontentloaded', timeout: 60000 })
        results.push({ path, ...(await waitForGameReady(page)) })
        await page.close()
      }
    } finally {
      await browser.close()
    }
    return results
  })
}

if (import.meta.url === new URL(process.argv[1], 'file://').href || process.argv[1]?.endsWith('playtest-ready.mjs')) {
  const results = await playtestReady()
  for (const row of results) {
    if (!row.ready) throw new Error(row.path + ' never reached __GAME__.ready')
  }
  console.log(JSON.stringify(results, null, 2))
}
