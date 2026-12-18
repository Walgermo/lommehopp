// Read-only. With GAME_URL set, check the public production deployment.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { chromium } from 'playwright'
import { createApp } from '../server.mjs'

const site = 'https://lommehopp.com'
const app = process.env.GAME_URL ? null : createApp({ dbPath: ':memory:' })
if (app) {
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
}
const base = app ? 'http://127.0.0.1:' + app.address().port : new URL(process.env.GAME_URL).origin
async function get(path, type) {
  const res = await fetch(base + path, { redirect: 'error' })
  assert.equal(res.status, 200, path)
  assert.ok(res.headers.get('content-type')?.startsWith(type), path + ' ' + res.headers.get('content-type'))
  return res
}

let browser
try {
  const robots = await (await get('/robots.txt', 'text/plain')).text()
  assert.deepEqual(robots.split(/\r?\n/).filter(Boolean), [
    'User-agent: *',
    'Disallow: /api/',
    'Sitemap: ' + site + '/sitemap.xml',
  ])
  browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] })
  const page = await browser.newPage({ javaScriptEnabled: false, viewport: { width: 360, height: 740 } })
  const sitemap = await (await get('/sitemap.xml', 'application/xml')).text()
  const urls = await page.evaluate((xml) => {
    const doc = new DOMParser().parseFromString(xml, 'application/xml')
    if (doc.querySelector('parsererror')) throw Error('Invalid sitemap XML')
    return Array.from(doc.querySelectorAll('urlset > url > loc'), (n) => n.textContent)
  }, sitemap)
  assert.deepEqual(urls.sort(), ['/', '/?hopp', '/?fri', '/triksparken.html', '/vannsklie.html', '/spillguide.html'].map((p) => site + p).sort())
  const titles = new Set()
  for (const url of urls) {
    const path = url.slice(site.length)
    const guide = path === '/spillguide.html'
    const standalone = path === '/triksparken.html' || path === '/vannsklie.html'
    const res = await page.goto(base + path)
    assert.equal(res.status(), 200)
    assert.equal(page.url(), base + path)
    assert.doesNotMatch(res.headers()['x-robots-tag'] || '', /noindex/i)
    const meta = (key) =>
      page.locator('meta[name="' + key + '"],meta[property="' + key + '"]').getAttribute('content')
    assert.equal(await meta('robots'), 'max-image-preview:large')
    const canonical = await page.locator('link[rel="canonical"]').getAttribute('href')
    assert.equal(canonical, (guide || standalone ? site : base) + path)
    assert.equal(await meta('og:url'), canonical)
    assert.equal(await page.title(), await meta('og:title'))
    titles.add(await page.title())
    assert.ok(await meta('description'))
    assert.ok(await meta('og:image:alt'))
    assert.equal(await meta('twitter:card'), 'summary_large_image')
    const image = new URL(await meta('og:image'))
    assert.equal(image.origin, new URL(canonical).origin)
    const png = Buffer.from(await (await get(image.pathname, 'image/png')).arrayBuffer())
    assert.equal(png.readUInt32BE(16), Number(await meta('og:image:width')))
    assert.equal(png.readUInt32BE(20), Number(await meta('og:image:height')))
    if (guide) {
      assert.equal(
        await page.locator('main img').evaluateAll((imgs) => imgs.filter((i) => i.naturalWidth > 0).length),
        5,
      )
      for (const width of [320, 390, 844, 1280]) {
        await page.setViewportSize({ width, height: 800 })
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      }
    } else {
      const data = JSON.parse(await page.locator('script[type="application/ld+json"]').textContent())
      if (standalone) {
        assert.equal(data['@type'], 'VideoGame')
        assert.equal(await page.isVisible('#sound'), false)
        assert.equal(data.url, canonical)
        assert.equal(await page.locator('noscript a').getAttribute('href'), '/spillguide.html')
        continue
      }
      assert.ok(data['@graph'].some((n) => n['@type'] === 'VideoGame' && n.name === 'Lommehopp'))
      assert.equal(await page.locator('#summary').innerText(), await meta('description'))
      await page.locator('#loading a[href="/spillguide.html"]').click({ trial: true, timeout: 3000 })
    }
    console.log(path, await page.title(), image.pathname)
  }
  assert.equal(titles.size, urls.length)
  for (const path of ['/admin.html', '/?review=control']) {
    assert.match(await (await get(path, 'text/html')).text(), /noindex,nofollow/)
  }
  assert.equal((await fetch(base + '/missing-seo-check')).status, 404)
  console.log('Passed', base)
} finally {
  await browser?.close()
  app?.close()
}
