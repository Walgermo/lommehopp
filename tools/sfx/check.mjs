// node tools/sfx/check.mjs [standalone HTML]
// Exercise the complete standalone catalog without a game server or GPU.
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'

const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] })
try {
  const page = await browser.newPage()
  const problems = []
  page.on('pageerror', (e) => problems.push(e.message))
  page.on('request', (request) => {
    if (/^https?:/.test(request.url())) problems.push(request.url())
  })
  await page.goto(pathToFileURL(process.argv[2] || 'artifacts/lommehopp-sfx.html').href)
  page.setDefaultTimeout(8500)
  await page.click('#play')
  await page.waitForFunction(() => document.querySelector('#status').textContent === 'B · Playing')
  await page.keyboard.press('a')
  await page.waitForFunction(() => document.querySelector('#status').textContent === 'A · Playing')
  await page.click('[data-id="hytta"]')
  await page.click('[data-id="ride"]')
  await page.click('#stop')
  // These bindings belong to the embedded player.
  /* global pending, player, current, catalog, render, gain, newCues */
  await page.evaluate(async () => {
    await pending
  })
  assert.equal(await page.evaluate(() => player.state === 'running' && !current), true)
  await page.locator('#volume').fill('0')
  await page.waitForFunction(() => gain.gain.value < 0.001)
  await page.setViewportSize({ width: 360, height: 740 })
  assert.equal(await page.evaluate(() => document.body.scrollWidth <= innerWidth), true)
  const result = await page.evaluate(async () => {
    let max = 0,
      count = 0
    for (const [id, , seconds] of catalog) {
      for (const version of [0, 1]) {
        const { peaks } = await render(id, seconds, version, 0.65, 'powder')
        const peak = Math.max(...peaks)
        const silent = !version && newCues.includes(id)
        if (!(peak < 1 && (silent ? peak === 0 : peak > 0.001))) throw Error([id, version, peak].join(' '))
        if (version) max = Math.max(max, peak)
        count++
      }
    }
    const energy = async (power, snow, start = 0) => {
      const { buffer } = await render('landing', 1.4, 1, power, snow)
      const data = buffer.getChannelData(0).subarray(start * buffer.sampleRate)
      return Math.sqrt(data.reduce((sum, x) => sum + x * x, 0) / data.length)
    }
    const light = await energy(0.12, 'powder')
    const heavy = await energy(0.93, 'powder')
    const tails = []
    for (const snow of ['powder', 'snow', 'ice']) tails.push(await energy(0.7, snow, 0.26))
    return { max, count, light, heavy, tails }
  })
  console.log(result)
  assert.ok(result.heavy > result.light * 1.5)
  assert.ok(result.tails[0] > result.tails[1] && result.tails[1] > result.tails[2])
  assert.deepEqual(problems, [])
} finally {
  await browser.close()
}
