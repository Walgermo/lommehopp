import { chromium } from 'playwright'
import { PNG } from 'pngjs'
import { deflateSync } from 'node:zlib'
import fs from 'node:fs'
import { labelAreas } from '../cards/labels.mjs'
const b = await chromium.launch({ channel: process.env.BROWSER || 'chrome', args: ['--mute-audio'] })
try {
  const p = await b.newPage({ viewport: { width: 1200, height: 630 } })
  p.on('pageerror', console.error)
  await p.routeWebSocket('**/*', () => {})
  const decode = (url) => Buffer.from(url.split(',').at(-1), 'base64')
  for (const mode of process.argv.includes('--fri')
    ? ['fri']
    : process.argv.includes('--points')
      ? ['points']
      : ['race', 'jump', 'fri', 'points']) {
    const points = mode === 'points',
      free = mode === 'fri',
      jump = mode === 'jump'
    await p.goto(
      (process.env.BASE || 'http://localhost:5184') +
        '/tools/card.html' +
        (mode === 'race' ? '' : '?' + mode),
    )
    await p.waitForFunction(() => window.done)
    if (process.argv.includes('--english')) {
      const rgba = PNG.sync.read(decode(await p.evaluate(() => poster(false, true)))).data
      const rgb = rgba.filter((_, i) => i % 4 !== 3)
      const parts = []
      for (const { x, y, width, height } of labelAreas) {
        for (let line = y; line < y + height; line++) {
          const offset = (line * 1200 + x) * 3
          parts.push(rgb.subarray(offset, offset + width * 3))
        }
      }
      const dot = PNG.sync.read(decode(await p.evaluate(() => digit('.'))))
      parts.push(dot.data.filter((_, i) => i % 4 === 3))
      fs.writeFileSync('cards/' + mode + '-en.deflate', deflateSync(Buffer.concat(parts)))
      continue
    }
    if (!jump)
      fs.writeFileSync(
        free ? 'public/fri.png' : points ? 'cards/hopp.png' : 'public/lommehopp.png',
        decode(await p.evaluate(() => poster(true))),
      )
    const pixels = PNG.sync.read(decode(await p.evaluate(() => poster(false)))).data
    const assets = [pixels.filter((_, i) => i % 4 !== 3)]
    for (const d of '0123456789:,m') {
      const img = PNG.sync.read(decode(await p.evaluate((text) => digit(text), d)))
      assets.push(img.data.filter((_, i) => i % 4 === 3))
    }
    fs.writeFileSync(
      points
        ? 'cards/points.deflate'
        : free
          ? 'cards/fri.deflate'
          : jump
            ? 'cards/jump.deflate'
            : 'cards/template.deflate',
      deflateSync(Buffer.concat(assets)),
    )
  }
} finally {
  await b.close()
}
