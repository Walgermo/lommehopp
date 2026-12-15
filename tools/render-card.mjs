import { chromium } from 'playwright'
import { PNG } from 'pngjs'
import { deflateSync } from 'node:zlib'
import fs from 'node:fs'
const b = await chromium.launch({ channel: process.env.BROWSER || 'chrome' })
try {
  const p = await b.newPage({ viewport: { width: 1200, height: 630 } })
  p.on('pageerror', console.error)
  await p.routeWebSocket('**/*', () => {})
  const decode = (url) => Buffer.from(url.split(',').at(-1), 'base64')
  for (const mode of process.argv.includes('--fri') ? ['fri'] : ['race', 'jump', 'fri']) {
    const free = mode === 'fri',
      jump = mode === 'jump'
    await p.goto(
      (process.env.BASE || 'http://localhost:5184') +
        '/tools/card.html' +
        (free ? '?fri' : jump ? '?jump' : ''),
    )
    await p.waitForFunction(() => window.done)
    fs.writeFileSync(
      free ? 'public/fri.png' : jump ? 'cards/hopp.png' : 'public/lommehopp.png',
      decode(await p.evaluate(() => poster(true))),
    )
    const pixels = PNG.sync.read(decode(await p.evaluate(() => poster(false)))).data
    const assets = [pixels.filter((_, i) => i % 4 !== 3)]
    for (const d of '0123456789:,m') {
      const img = PNG.sync.read(decode(await p.evaluate((text) => digit(text), d)))
      assets.push(img.data.filter((_, i) => i % 4 === 3))
    }
    fs.writeFileSync(
      free ? 'cards/fri.deflate' : jump ? 'cards/jump.deflate' : 'cards/template.deflate',
      deflateSync(Buffer.concat(assets)),
    )
  }
} finally {
  await b.close()
}
