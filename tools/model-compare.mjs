#!/usr/bin/env node
// Before/after renders of compressed models (tools/build-assets.mjs).
//
//   npx vite --port 5413 &
//   BEFORE_DIR=/tmp/base/dist OUT=/tmp/compare node tools/model-compare.mjs hopper hytta/feast
//
// BEFORE_DIR holds the uncompressed files (a build or checkout of the commit
// before compression). Each model is rendered lit and as view-space normals
// from the same camera. Writes <name>-<shading>-{before,after}.png and prints
// the per-pixel difference (mean and 99th percentile over all channels).
import { chromium } from 'playwright'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PNG } from 'pngjs'

const base = process.env.GAME_URL || 'http://127.0.0.1:5413'
const beforeDir = process.env.BEFORE_DIR
const out = process.env.OUT || 'artifacts/model-compare'
const size = Number(process.env.SIZE || 640)
const names = process.argv.slice(2)
if (!beforeDir || !names.length) throw Error('BEFORE_DIR=<dir> node tools/model-compare.mjs <model> ...')
mkdirSync(out, { recursive: true })

function diff(a, b) {
  const x = PNG.sync.read(a),
    y = PNG.sync.read(b)
  const deltas = []
  let differing = 0
  for (let i = 0; i < x.data.length; i += 4) {
    let pixel = 0
    for (let c = 0; c < 3; c++) {
      const d = Math.abs(x.data[i + c] - y.data[i + c])
      deltas.push(d)
      pixel = Math.max(pixel, d)
    }
    if (pixel > 8) differing++
  }
  deltas.sort((p, q) => p - q)
  const mean = deltas.reduce((s, d) => s + d, 0) / deltas.length
  return { mean: +mean.toFixed(3), p99: deltas[Math.floor(deltas.length * 0.99)], over8: differing }
}

const browser = await chromium.launch({ channel: 'chrome', args: ['--ignore-gpu-blocklist'] })
const report = []
try {
  const page = await browser.newPage({ viewport: { width: size, height: size } })
  page.on('pageerror', (e) => console.error(e))
  await page.route('**/before/**', (route) =>
    route.fulfill({ body: readFileSync(join(beforeDir, new URL(route.request().url()).pathname.slice(8))) }),
  )
  await page.goto(base + '/tools/model-compare.html?size=' + size)
  await page.waitForFunction(() => window.ready, null, { timeout: 120000 })
  for (const name of names) {
    for (const shading of ['lit', 'normals']) {
      const shots = await page.evaluate(
        ([b, a, s]) => window.compare(b, a, undefined, s),
        ['/before/' + name + '.glb', '/' + name + '.glb', shading],
      )
      const file = name.replace('/', '-') + '-' + shading
      const png = (k) => Buffer.from(shots[k].split(',')[1], 'base64')
      writeFileSync(join(out, file + '-before.png'), png('before'))
      writeFileSync(join(out, file + '-after.png'), png('after'))
      const row = { model: name, shading, ...diff(png('before'), png('after')) }
      report.push(row)
      console.log(row)
    }
  }
} finally {
  await browser.close()
}
writeFileSync(join(out, 'model-compare.json'), JSON.stringify(report, null, 2) + '\n')
