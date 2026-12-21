// Fixed-scene screenshots for before/after comparisons on the WebGL backend.
// GAME_DIST=dist OUT=dir SHOTS='name:path:tier:scene,...' node tools/capture-scenes.mjs
import { once } from 'node:events'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createApp } from '../server.mjs'

const out = process.env.OUT || 'artifacts/scenes'
await mkdir(out, { recursive: true })
const app = createApp({ dbPath: ':memory:', dist: process.env.GAME_DIST || 'dist' })
app.listen(0, '127.0.0.1')
await once(app, 'listening')
const base = 'http://127.0.0.1:' + app.address().port
const shots = (process.env.SHOTS || 'downhill:/?:kvalitet:active-play').split(',').map((s) => s.split(':'))
const size = (process.env.SIZE || '1280x720').split('x').map(Number)
const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio', '--use-angle=swiftshader'] })
try {
  for (const [name, path, tier, scene, extra = ''] of shots) {
    const page = await browser.newPage({ viewport: { width: size[0], height: size[1] }, locale: 'nb-NO' })
    page.on('pageerror', (e) => console.error(name, 'pageerror', e.message))
    page.on('console', (m) => m.type() === 'error' && console.error(name, m.text().slice(0, 300)))
    await page.addInitScript(() => {
      Object.assign(localStorage, { sound: 'off', music: 'off', nick: 'Test', light: 'sol' })
      let state = 34
      Math.random = () => (state = (Math.imul(1664525, state) + 1013904223) >>> 0) / 4294967296
      // Deterministic clock and frame pump: after the scene is placed, frames
      // run only when the harness asks, each 1/60 s apart.
      let t = 0
      performance.now = () => t
      const real = window.requestAnimationFrame.bind(window)
      let queue = []
      window.__manualFrames = false
      window.requestAnimationFrame = (cb) => {
        if (window.__manualFrames) return queue.push(cb)
        return real((ms) => {
          t += 16.667
          cb(t)
        })
      }
      window.__pump = (n) => {
        for (let i = 0; i < n; i++) {
          const run = queue
          queue = []
          t += 16.667
          for (const cb of run) cb(t)
        }
      }
    })
    const sep = path.includes('?') ? '&' : '?'
    await page.goto(base + path + sep + 'debug=1&vaer=sol&grafikk=' + tier + '&renderer=webgl' + (extra ? '&' + extra : ''))
    await page.waitForFunction(() => window.__GAME__?.ready, null, { timeout: 240000 })
    if (scene && (await page.isVisible('#welcome'))) {
      await page.click('#welcome', { timeout: 240000 })
      if (await page.isVisible('#modePicker')) await page.click('[data-preview=fjellside]', { timeout: 240000 })
    }
    if (scene) {
      // Twice: effects that reuse the previous frame (screen AO, exposure
      // history) then see the same camera instead of the ready screen.
      for (let i = 0; i < Number(process.env.REPEAT || 2); i++)
        await page.evaluate((s) => {
          __GAME__.setPaused(true)
          return __GAME__.setScene(s)
        }, scene)
    }
    await page.waitForTimeout(1500)
    await page.evaluate(() => (window.__manualFrames = true))
    await page.waitForTimeout(500)
    await page.evaluate((n) => window.__pump(n), Number(process.env.FRAMES || 3))
    const info = await page.evaluate(() => ({ tier: __GAME__.state.tier, lens: { ...document.querySelector('canvas')?.dataset }, perf: __GAME__.perf.render }))
    await page.screenshot({ path: join(out, name + '.png') })
    console.log(name, JSON.stringify(info))
    await page.close()
  }
} finally {
  await browser.close()
  app.close()
}
