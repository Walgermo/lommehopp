// Muted, isolated browser sessions and a disposable local database only.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { chromium } from 'playwright'
import { createApp } from '../server.mjs'
import { testInbox } from './test-inbox.mjs'
import { starter, wardrobeKey } from '../src/wardrobe.js'
import { attachRush } from '../rooms.mjs'

const inbox = testInbox()
const app = createApp({ auth: inbox.auth, dbPath: ':memory:', dist: process.env.GAME_DIST })
const stop = attachRush(app)
app.listen(0, '127.0.0.1')
await once(app, 'listening')
const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] })
const errors = []
const seen = []
const seats = []
const inputs = new Map()
const outfit = { ...starter(), body: 2, skis: 2, gloves: 1 }
try {
  async function player(name, width, height) {
    const page = await browser.newPage({ locale: width < 600 ? 'en-US' : 'nb-NO', viewport: { width, height }, hasTouch: width < 600 })
    page.setDefaultTimeout(12000)
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('websocket', ws => {
      ws.on('framereceived', ({ payload }) => {
        const packet = JSON.parse(payload)
        if (name === 'Siri' && packet.type === 'welcome') seats.push(packet.id)
      })
      ws.on('framesent', ({ payload }) => {
        const packet = JSON.parse(payload)
        if (packet.type === 'input' && !inputs.has(name)) inputs.set(name, packet)
      })
    })
    await page.addInitScript(() => localStorage.setItem('sound', 'off'))
    if (name === 'Siri') await page.addInitScript(([key, outfit]) => {
      localStorage.setItem(key, JSON.stringify({ outfit, slots: [{ ...outfit, body: 1 }] }))
    }, [wardrobeKey, outfit])
    else page.on('websocket', ws => ws.on('framereceived', ({ payload }) => {
      const packet = JSON.parse(payload)
      if (packet.type === 'looks') seen.push(...Object.values(packet.looks))
    }))
    await page.goto('http://127.0.0.1:' + app.address().port + '/fjordrush.html')
    await page.fill('#nick', name)
    if (width >= 600) {
      await page.click('#private')
      await page.waitForSelector('#rushRegister')
      await page.click('#split')
      await page.waitForSelector('#rightName')
      assert.equal(await page.inputValue('#leftName'), name)
      assert.equal(await page.isVisible('#rushRegister'), false)
      await page.click('#splitBack')
    }
    await page.click('#public')
    await page.waitForSelector('#rushRegister')
    assert.equal(await page.evaluate(() => localStorage.getItem('lh-profile-v1')), null)
    await page.click('#rushRegister')
    await inbox.confirm(page, name + '@example.com')
    await page.waitForSelector('#ready')
    return page
  }
  const a = await player('Siri', 1280, 800)
  assert.ok(await a.isDisabled('#ready'))
  await a.click('[data-shot=finish]')
  await a.click('#practice')
  await a.waitForSelector('#endPractice')
  const b = await player('Ola', 390, 844)
  assert.equal(a.url(), b.url())
  assert.deepEqual(seen, [{ model: 'alpine', outfit }])
  await a.waitForFunction(() => document.getElementById('online').textContent === '2')
  await a.click('#endPractice')
  await a.waitForSelector('#roster button:nth-child(2)')
  await a.waitForFunction(() => document.getElementById('ready').textContent === 'Start løpet' && !document.getElementById('ready').disabled)
  assert.equal(await a.innerText('#ready').then(s => s.toLowerCase()), 'start løpet')
  assert.equal(await b.textContent('#ready'), 'Not ready')
  await b.click('#roster button:first-child')
  assert.equal(await b.getAttribute('#roster button:first-child', 'aria-pressed'), 'true')
  const touch = await b.context().newCDPSession(b)
  await a.click('#ready')
  await Promise.all([a, b].map((p) => p.waitForSelector('body[data-view=countdown] #hud')))
  const box = await b.locator('[data-key="ArrowLeft"]').boundingBox()
  await a.keyboard.down('ArrowRight')
  await a.keyboard.down('Space')
  await touch.send('Input.dispatchTouchEvent', {
    type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }],
  })
  await Promise.all([a, b].map((p) => p.waitForSelector('body[data-view=race] #hud')))
  await a.keyboard.up('Space')
  await a.keyboard.up('ArrowRight')
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  assert.equal(inputs.get('Siri')?.steer, 1)
  assert.equal(inputs.get('Siri')?.jump, false)
  assert.equal(inputs.get('Ola')?.steer, -1)
  assert.equal(await a.textContent('#rushCamera'), 'Kamera · Oversikt')
  await a.keyboard.press('c')
  assert.equal(await a.textContent('#rushCamera'), 'Kamera · Førsteperson')
  await b.click('#menu')
  assert.equal(await b.textContent('#rushCamera'), 'Camera · Wide')
  await b.click('#rushCamera')
  assert.equal(await b.textContent('#rushCamera'), 'Camera · First person')
  await b.click('#resume')
  await a.reload()
  await a.waitForSelector('body[data-view=race] #hud')
  assert.equal(await a.textContent('#rushCamera'), 'Kamera · Førsteperson')
  assert.equal(seats.length, 2)
  assert.equal(seats[1], seats[0])
  assert.equal(a.url(), b.url())
  await a.goto('http://127.0.0.1:' + app.address().port + '/fjordrush.html')
  await a.waitForFunction(() => document.getElementById('today').textContent === '2')
  assert.equal(await a.textContent('#week'), '2')
  await a.click('#split')
  await a.waitForSelector('#rightName')
  assert.equal(await a.inputValue('#leftName'), 'Siri')
  const identity = () => a.evaluate(() => [localStorage['lh-player-v1'], localStorage['lh-profile-v1']])
  const original = await identity()
  const requests = []
  a.on('request', (r) => {
    if (new URL(r.url()).pathname === '/api/profile') requests.push(r.url())
  })
  await a.fill('#rightName', 'siri')
  await a.click('#splitStart')
  assert.equal(await a.locator('#rightName').evaluate((field) => field.validity.customError), true)
  await a.selectOption('#guestDesign', '0')
  await a.fill('#rightName', 'Kim')
  await a.click('#splitStart')
  await a.waitForSelector('#splitHud')
  await a.waitForFunction(() => document.querySelector('#rightHud strong').textContent.includes('Kim'))
  const colors = await a.locator('#splitHud > div').evaluateAll((panels) =>
    panels.map((p) => p.style.getPropertyValue('--dye')),
  )
  assert.notEqual(colors[0], colors[1])
  await a.click('#menu')
  await a.click('#rushCamera')
  assert.equal(await a.textContent('#rushCamera'), 'Kamera · Nært')
  await a.click('#restartSplit')
  assert.match(await a.textContent('#rightHud strong'), /Kim$/)
  assert.deepEqual(await identity(), original)
  assert.deepEqual(requests, [])

  await a.goto('http://127.0.0.1:' + app.address().port + '/fjordrush.html')
  await a.click('#split')
  await a.waitForSelector('#rightName')
  requests.length = 0
  await a.click('#splitStart')
  await a.waitForSelector('#splitHud')
  await a.waitForFunction(() => document.querySelector('#rightHud strong').textContent.includes('Gjest'))
  assert.deepEqual(await identity(), original)
  assert.deepEqual(requests, [])
  assert.deepEqual(errors, [])
  console.log('Desktop and touch profiles registered, same WebSocket room, race and local guest split screen.')
} finally {
  await browser.close()
  stop()
  app.close()
}
