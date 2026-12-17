// npm run build && node tools/check-start.mjs
import { chromium } from 'playwright'
import { createApp } from '../server.mjs'
import { once } from 'node:events'
import assert from 'node:assert/strict'

const app = createApp({ dbPath: ':memory:' })
app.listen(0, '127.0.0.1')
await once(app, 'listening')
const base = 'http://127.0.0.1:' + app.address().port
const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] })
try {
  for (const mobile of [false, true]) {
    const page = await browser.newPage({
      locale: 'nb-NO',
      viewport: mobile ? { width: 375, height: 812 } : { width: 1180, height: 740 },
      isMobile: mobile,
      hasTouch: mobile,
    })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.addInitScript(() => {
      localStorage.nick = 'Prøvehopp'
      window.requestAnimationFrame = (fn) => (window.paint = fn)
      const connect = AudioNode.prototype.connect
      AudioNode.prototype.connect = function (dest, ...args) {
        if (dest instanceof AudioDestinationNode) {
          window.level = this.context.createAnalyser()
          this.connect(window.level)
        }
        return connect.call(this, dest, ...args)
      }
    })
    await page.goto(base + '/?hopp')
    await page.waitForFunction(() => window.paint, null, { polling: 50, timeout: 8000 })
    const frame = (n, dt = 60) =>
      page.evaluate(
        ([n, dt]) => {
          for (let i = 0; i < n; i++) window.paint((window.now = (window.now || performance.now()) + dt))
          return [
            document.querySelector('#push').disabled,
            document.querySelector('#clock').textContent,
            document.querySelector('#cue').textContent,
          ]
        },
        [n, dt],
      )
    await frame(1)
    await page.keyboard.press('Enter')
    await page.keyboard.press('ArrowRight')
    await frame(4)
    await page.waitForTimeout(600)
    const volume = () =>
      page.evaluate(() => {
        const x = new Float32Array(window.level.fftSize)
        window.level.getFloatTimeDomainData(x)
        return Math.max(...x.map(Math.abs))
      })
    assert.ok((await volume()) > 0.0001)
    await page.click('#menuButton')
    await page.click('#audio')
    await page.waitForTimeout(400)
    assert.ok((await volume()) < 0.0001)
    await page.click('#audio')
    await page.click('#gameMenu .x')
    await page.click('#drop')
    await page.locator('body[data-mode=run]').waitFor({ state: 'attached' })
    assert.equal(await page.locator('#takeoff .timing').count(), 0)
    let cm, approachFrames = 0
    for (let i = 0; i < 180; i++) {
      const [disabled, gap] = await frame(1, 34)
      if (parseInt(gap) <= 55) approachFrames++
      if (!disabled && parseInt(gap) <= 11) {
        cm = gap
        break
      }
    }
    assert.ok(cm)
    // The last 44 cm on this gate take about 16 frames at 34 ms.
    assert.ok(approachFrames >= 14 && approachFrames <= 18, 'inrun frames: ' + approachFrames)
    assert.equal(await page.textContent('#pushLabel'), 'Sats · ett trykk')
    assert.ok(await page.isHidden('#cue'))
    if (process.env.SHOTS)
      await page.screenshot({ path: process.env.SHOTS + '/sats-' + (mobile ? 'phone' : 'desktop') + '.jpg' })
    if (mobile) await page.tap('#push')
    else await page.keyboard.down('Space')
    const [disabled, , cue] = await frame(1, 20)
    assert.ok(disabled)
    assert.match(cue, /Perfekt sats|God sats/)
    await frame(8, 50)
    if (!mobile) await page.keyboard.up('Space')
    assert.ok(await page.isHidden('#takeoff'))
    assert.deepEqual(errors, [])
    console.log(mobile ? 'Touch' : 'Keyboard', cm, cue, 'ambient wind and mute passed')
    await page.close()
  }
  const page = await browser.newPage({ locale: 'nb-NO' })
  await page.addInitScript(() =>
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw Error('disabled')
      },
    }),
  )
  await page.goto(base + '/?natt')
  await page.waitForSelector('#loading', { state: 'hidden', timeout: 9000 })
  await page.route('**/lykt.glb', (route) => route.abort())
  await page.reload()
  await page.getByText('Last på nytt').waitFor({ timeout: 6000 })
  assert.ok(await page.isHidden('#menuButton'))
  assert.ok(await page.isHidden('#welcome'))
  console.log('Blocked storage, night start and missing model fallback passed')
} finally {
  await browser.close()
  app.close()
}
