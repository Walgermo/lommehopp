#!/usr/bin/env node
// Screenshot consecutive frames of a moving rider with the bench's virtual
// clock and frame stepping (src/gpu/bench.js), so two builds render exactly
// the same simulated frames. Used to check that the shadow update policy
// (src/gpu/shadow-policy.js) never lets the rider's shadow lag.
//
//   GAME_DIST=/tmp/base/dist OUT=/tmp/shadow/before node tools/shadow-frames.mjs
//   GAME_DIST=dist OUT=/tmp/shadow/after node tools/shadow-frames.mjs
//
// FRAMES=90,91,92 picks bench frames after the drop; PAGE picks the mode.

import { chromium } from 'playwright'
import { once } from 'node:events'
import { mkdir } from 'node:fs/promises'
import { createApp } from '../server.mjs'

const frames = (process.env.FRAMES || '90,91,92').split(',').map(Number)
const tier = process.env.TIER || 'ultra'
const out = process.env.OUT || 'artifacts/shadow-frames'
const [width, height] = (process.env.VIEWPORT || '960x540').split('x').map(Number)
const path = process.env.PAGE || '/'
await mkdir(out, { recursive: true })

const app = createApp({ dbPath: ':memory:', dist: process.env.GAME_DIST || 'dist' })
app.listen(0, '127.0.0.1')
await once(app, 'listening')
const base = 'http://127.0.0.1:' + app.address().port
const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] })
try {
  const page = await browser.newPage({ viewport: { width, height } })
  await page.addInitScript(() => {
    localStorage.sound = 'off'
    localStorage.music = 'off'
    localStorage.nick = 'Bench'
  })
  const query = `bench=1&benchWait=1&benchStep=1&benchFrames=100000&benchWarmup=0&renderer=webgl&grafikk=${tier}&vaer=sol`
  const hash = path === '/' || path.startsWith('/?') ? '#fortsett' : ''
  await page.goto(base + path + (path.includes('?') ? '&' : '?') + query + hash, {
    waitUntil: 'domcontentloaded',
  })
  await page.waitForFunction(() => window.__GAME__?.ready && window.__LOMMEHOPP_BENCH__, null, {
    timeout: 900000,
    polling: 250,
  })
  await page.evaluate(() => (window.__BENCH_GO__ = true))
  for (const frame of frames) {
    await page.evaluate((k) => (window.__BENCH_ALLOW__ = k), frame)
    await page.waitForFunction((k) => window.__LOMMEHOPP_BENCH__.frame >= k - 1, frame, {
      timeout: 1800000,
      polling: 200,
    })
    // Frame k runs right after frame k-1 is closed; let it present.
    await page.waitForTimeout(1500)
    const shadow = await page.evaluate(() => window.__LOMMEHOPP_SHADOW__?.stats ?? null)
    await page.locator('canvas#view').screenshot({ path: `${out}/frame-${frame}.png` })
    console.log(
      frame,
      JSON.stringify(shadow),
      JSON.stringify(await page.evaluate(() => window.__GAME__.state.s)),
    )
  }
} finally {
  await browser.close()
  app.close()
}
