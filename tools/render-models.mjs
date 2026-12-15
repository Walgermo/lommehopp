import { chromium } from 'playwright'
import fs from 'node:fs'
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const p = await browser.newPage()
  p.on('pageerror', console.error)
  await p.goto('http://localhost:5184/tools/models.html')
  await p.waitForFunction(() => window.thumbs)
  const data = await p.evaluate(() => window.thumbs)
  fs.mkdirSync('public/models', { recursive: true })
  for (const [id, url] of Object.entries(data))
    fs.writeFileSync('public/models/' + id + '.png', Buffer.from(url.split(',')[1], 'base64'))
} finally {
  await browser.close()
}
