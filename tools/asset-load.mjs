#!/usr/bin/env node
// Bytes and time-to-ready per entry page, cold cache, from a build.
//
//   npm run build && node tools/asset-load.mjs
//   PAGES=race,hytta NETWORK=fast4g node tools/asset-load.mjs
//   GAME_DIST=/tmp/base/dist LOAD_OUT=/tmp/before.json node tools/asset-load.mjs
//
// Each page opens in a fresh browser context with the HTTP cache disabled and
// Chrome DevTools Protocol network events recorded. `encodedDataLength` is
// what crossed the wire (headers included). The page is measured twice over:
// up to `window.__GAME__.ready` (what the loading state waits for) and for
// AFTER_MS more (what streams in once the player can start, plus whatever
// the mode's start action pulls in when START=1 presses it).
//
// NETWORK=fast4g applies Chrome DevTools' "Fast 4G" profile (9 Mbps down,
// 1.5 Mbps up, 60 ms RTT x 2.75 latency multiplier = 165 ms), NETWORK=none
// leaves the loopback unthrottled. SwiftShader renders on the CPU, so ready
// time includes shader compiles; `networkMs` (the last byte before ready)
// isolates the download part. ?prewarm=0 skips the shader warm-up so the
// number is dominated by loading, not by software compiles.

import { chromium } from 'playwright'
import { once } from 'node:events'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { createApp } from '../server.mjs'

export const PAGES = {
  race: '/?renderer=webgl&prewarm=0#fortsett',
  jump: '/?hopp&renderer=webgl&prewarm=0#fortsett',
  fri: '/?fri=123456&renderer=webgl&prewarm=0#fortsett',
  pond: '/vannsklie.html?renderer=webgl&prewarm=0',
  park: '/triksparken.html?renderer=webgl&prewarm=0',
  krasj: '/krasj.html?renderer=webgl&prewarm=0',
  hytta: '/hytta.html?renderer=webgl&prewarm=0',
  rush: '/fjordrush.html?renderer=webgl&prewarm=0',
}
export const NETWORKS = {
  none: null,
  fast4g: { latency: 165, downloadThroughput: (9e6 / 8) * 0.9, uploadThroughput: (1.5e6 / 8) * 0.9 },
}

/** Group requests by asset class for the report. */
export function classify(url, type) {
  const path = new URL(url).pathname
  const ext = path.match(/\.(\w+)$/)?.[1] ?? ''
  if (ext === 'glb') return 'model'
  if (['ktx2', 'webp', 'png', 'jpg', 'svg', 'ico'].includes(ext)) return 'image'
  if (['mp3', 'ogg', 'opus', 'webm', 'm4a', 'wav'].includes(ext)) return 'audio'
  if (ext === 'mp4') return 'video'
  if (ext === 'wasm' || path.includes('basis_transcoder')) return 'decoder'
  if (ext === 'js' || type === 'Script') return 'script'
  if (ext === 'css' || type === 'Stylesheet') return 'style'
  if (['woff', 'woff2'].includes(ext) || type === 'Font') return 'font'
  if (ext === 'html' || type === 'Document') return 'document'
  if (path.startsWith('/api/')) return 'api'
  return 'other'
}

const list = (value, fallback) =>
  (value || fallback)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)

async function measure(browser, base, name, network, afterMs) {
  const context = await browser.newContext({ viewport: { width: 640, height: 360 } })
  await context.addInitScript(() => {
    localStorage.sound = 'off'
    localStorage.music = 'off'
    localStorage.nick = 'Load'
  })
  const page = await context.newPage()
  const cdp = await context.newCDPSession(page)
  await cdp.send('Network.enable')
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true })
  if (network) await cdp.send('Network.emulateNetworkConditions', { offline: false, ...network })
  const requests = new Map()
  let phase = 'load'
  const t0 = Date.now()
  cdp.on('Network.requestWillBeSent', ({ requestId, request, type }) => {
    if (!request.url.startsWith('data:') && !request.url.startsWith('blob:'))
      requests.set(requestId, { url: request.url, type, phase, start: Date.now() - t0 })
  })
  cdp.on('Network.loadingFinished', ({ requestId, encodedDataLength }) => {
    const r = requests.get(requestId)
    if (r) Object.assign(r, { bytes: encodedDataLength, end: Date.now() - t0 })
  })
  cdp.on('Network.loadingFailed', ({ requestId, canceled }) => {
    const r = requests.get(requestId)
    if (r) Object.assign(r, { failed: canceled ? 'canceled' : 'failed', end: Date.now() - t0 })
  })
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e.message || e).slice(0, 200)))
  let readyMs = null
  try {
    await page.goto(base + PAGES[name], { waitUntil: 'domcontentloaded', timeout: 300000 })
    await page.waitForFunction(() => window.__GAME__?.ready, null, { timeout: 900000, polling: 100 })
    readyMs = Date.now() - t0
  } catch (error) {
    errors.push('not ready: ' + String(error.message || error).slice(0, 200))
  }
  phase = 'after'
  if (process.env.START === '1') await page.keyboard.press('Space').catch(() => {})
  await page.waitForTimeout(afterMs)
  await context.close()
  const rows = [...requests.values()].filter((r) => r.bytes != null || r.failed)
  const sum = (filter) => rows.filter(filter).reduce((s, r) => s + (r.bytes ?? 0), 0)
  const byClass = {}
  for (const r of rows) {
    const c = classify(r.url, r.type)
    byClass[c] ??= { load: 0, after: 0, files: 0 }
    byClass[c][r.phase] += r.bytes ?? 0
    byClass[c].files++
  }
  const beforeReady = rows.filter((r) => r.phase === 'load' && r.end != null)
  return {
    page: name,
    url: PAGES[name],
    network: network ? process.env.NETWORK || 'fast4g' : 'none',
    readyMs,
    networkMs: beforeReady.length ? Math.max(...beforeReady.map((r) => r.end)) : null,
    bytesToReady: sum((r) => r.phase === 'load'),
    bytesAfterReady: sum((r) => r.phase === 'after'),
    requestsToReady: beforeReady.length,
    byClass,
    files: rows
      .map((r) => ({
        path: new URL(r.url).pathname.replace(/^\/assets\/(.*)-[\w-]{8}(\.\w+)$/, '/assets/$1$2'),
        bytes: r.bytes ?? 0,
        phase: r.phase,
        ...(r.failed && { failed: r.failed }),
      }))
      .filter((f) => f.bytes > 20000 || f.failed)
      .sort((a, b) => b.bytes - a.bytes),
    errors: errors.slice(0, 6),
  }
}

if (import.meta.url === 'file://' + process.argv[1]) {
  const pages = list(process.env.PAGES, Object.keys(PAGES).join(','))
  const network = NETWORKS[process.env.NETWORK || 'fast4g']
  const afterMs = Number(process.env.AFTER_MS || 5000)
  const app = createApp({ dbPath: ':memory:', dist: process.env.GAME_DIST || 'dist' })
  app.listen(Number(process.env.PORT || 0), '127.0.0.1')
  await once(app, 'listening')
  const base = 'http://127.0.0.1:' + app.address().port
  const browser = await chromium.launch({
    channel: process.env.BENCH_CHANNEL || 'chrome',
    args: ['--mute-audio', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
  })
  const report = {
    when: new Date().toISOString(),
    dist: process.env.GAME_DIST || 'dist',
    network: process.env.NETWORK || 'fast4g',
    afterMs,
    runs: [],
  }
  try {
    for (const name of pages) {
      const run = await measure(browser, base, name, network, afterMs)
      report.runs.push(run)
      const mb = (b) => (b / 1e6).toFixed(2) + ' MB'
      console.log(
        name.padEnd(6),
        'ready',
        run.readyMs,
        'ms, network',
        run.networkMs,
        'ms,',
        mb(run.bytesToReady),
        'to ready +',
        mb(run.bytesAfterReady),
        'after',
        run.errors.length ? run.errors : '',
      )
    }
  } finally {
    await browser.close()
    app.close()
  }
  const out = process.env.LOAD_OUT || 'artifacts/asset-load.json'
  await mkdir(dirname(out), { recursive: true })
  await writeFile(out, JSON.stringify(report, null, 2) + '\n')
  console.log('Wrote', out)
}
