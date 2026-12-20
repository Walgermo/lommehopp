import test from 'node:test'
import assert from 'node:assert/strict'
import { readdir } from 'node:fs/promises'
import { chromium } from 'playwright'
import { createServer } from 'vite'

test('Caldera tiles load once, retain data channels and fail to a neutral surface', async (t) => {
  const server = await createServer({
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { host: '127.0.0.1', port: 0, hmr: false },
  })
  t.after(() => server.close())
  await server.listen()
  const browser = await chromium.launch({ channel: 'chrome' })
  t.after(() => browser.close())
  const page = await browser.newPage()
  const requests = []
  page.on('request', (r) => {
    if (r.url().includes('/caldera/')) requests.push(r.url())
  })
  await page.route('**/probe', (r) => r.fulfill({ contentType: 'text/html', body: '<canvas></canvas>' }))
  await page.route('**/missing.webp', (r) => r.abort())
  await page.goto(server.resolvedUrls.local[0] + 'probe')
  const tags = (await readdir('public/caldera')).filter((f) => f.endsWith('.webp')).map((f) => f.slice(0, -5))
  const rows = await page.evaluate(async (tags) => {
    const { calderaMap, calderaReady } = await import('/src/gpu/caldera.js')
    const first = tags.map(calderaMap)
    await Promise.all([calderaReady(...tags), calderaReady('missing')])
    const canvas = document.querySelector('canvas')
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    return tags.concat('missing').map((tag, i) => {
      const map = calderaMap(tag)
      const { width, height } = map.image
      canvas.width = width
      canvas.height = height
      ctx.drawImage(map.image, 0, 0)
      const pixels = ctx.getImageData(0, 0, width, height).data
      const mean = [0, 0, 0, 0]
      for (let j = 0; j < pixels.length; j++) mean[j % 4] += pixels[j] / (width * height)
      return { tag, shared: first[i] === map, colorSpace: map.colorSpace, mean, width, height }
    })
  }, tags)
  assert.equal(requests.length, tags.length + 1)
  assert.equal(rows.pop().width, 1)
  assert.ok(tags.includes('basalt') && tags.includes('walnut') && tags.includes('pebbles'))
  for (const { tag, shared, colorSpace, mean, width, height } of rows) {
    assert.ok(shared && width === height && width >= 128, tag)
    assert.equal(colorSpace, '', tag)
    assert.ok(Math.abs(mean[0] - 128) < 3 && Math.abs(mean[1] - 128) < 3, tag + ' tilts the surface')
    assert.ok(mean[2] > 0 && mean[2] < 255, tag + ' has no roughness')
    assert.ok(Math.abs(mean[3] - 128) < 10, tag + ' shifts exposure')
  }
})
