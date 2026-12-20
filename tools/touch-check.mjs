import { advanceCountdown } from './advance-countdown.mjs'
import { gameClock } from '../test/attempt.mjs'
// npm run build && node tools/touch-check.mjs
// Isolated, in-memory leaderboards. Never post test results to a public server.
import { chromium } from 'playwright'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { createApp } from '../server.mjs'
const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] })
const app = createApp({ attemptNow: gameClock(), dbPath: ':memory:', dist: process.env.GAME_DIST })
app.listen(0, '127.0.0.1')
await once(app, 'listening')
try {
  const base = 'http://127.0.0.1:' + app.address().port + '/'
  const p = await browser.newPage({
    locale: 'nb-NO',
    isMobile: true,
    hasTouch: true,
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
  })
  const errors = [],
    posts = []
  p.setDefaultTimeout(8000)
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('request', (r) => {
    if (r.method() === 'POST' && r.url().includes('/api/scores')) posts.push(r.postDataJSON())
  })
  await p.addInitScript(() => {
    localStorage.sound = 'off'
    // The game, picker and rival generator may all schedule the next frame.
    const callbacks = new Map()
    let id = 0
    window.requestAnimationFrame = (fn) => {
      callbacks.set(++id, fn)
      return id
    }
    window.cancelAnimationFrame = (key) => callbacks.delete(key)
    window.paint = (now) => {
      for (const key of [...callbacks.keys()]) {
        const fn = callbacks.get(key)
        callbacks.delete(key)
        fn?.(now)
      }
    }
  })
  const frame = (n = 1, dt = 90) =>
    p.evaluate(
      ([n, dt]) => {
        for (let i = 0; i < n; i++) window.paint((window.now = (window.now || performance.now()) + dt))
        return document.body.dataset.mode
      },
      [n, dt],
    )
  const open = async (q) => {
    await p.goto(base + q)
    await p.waitForFunction(() => window.paint && document.body.dataset.mode === 'ready', null, {
      polling: 50,
    })
    await p.waitForFunction(() => {
      window.paint((window.now = (window.now || performance.now()) + 16))
      return window.__GAME__?.ready
    }, null, { polling: 30 })
    await p.locator('#welcome').tap()
    if (await p.isVisible('#modePicker')) await p.locator('[data-preview=fjellside]').tap()
  }
  const tap = (sel) => p.locator(sel).tap()
  await open('')
  assert.match(await p.innerText('#menuButton'), /^meny$/i)
  assert.ok(await p.isHidden('#menuButton kbd'))
  assert.ok(await p.isHidden('#skySwitch'))
  await tap('#menuButton')
  assert.ok(await p.isVisible('#skySwitch'))
  await tap('#skySwitch')
  assert.equal(await p.getAttribute('#skySwitch', 'aria-pressed'), 'true')
  await tap('#skySwitch')
  await tap('#gameMenu .x')
  await tap('#drop')
  const selection = (selector) => p.locator(selector).evaluate((node) => getComputedStyle(node).userSelect)
  assert.equal(await selection('#nick'), 'text')
  for (const selector of ['#sports a[href="/?hopp"]', '#choose img', '#drop kbd', '#pop span:first-of-type', '#pushLabel', '#submit'])
    assert.equal(await selection(selector), 'none', selector)
  await p.fill('#nick', '  ')
  await tap('#submit')
  assert.equal(await frame(), 'ready')
  await p.fill('#nick', 'Mobiltest')
  await tap('#submit')
  await advanceCountdown(p)
  assert.equal(await frame(14), 'run')
  const session = await p.context().newCDPSession(p)
  const send = (type, ...touchPoints) => session.send('Input.dispatchTouchEvent', { type, touchPoints })
  const left = { id: 1, x: 60, y: 440 },
    right = { id: 1, x: 330, y: 440 }
  await send('touchStart', left)
  await frame()
  assert.equal(await p.isVisible('#turnL.held'), true)
  await send('touchMove', right)
  await frame()
  assert.equal(await p.isVisible('#turnR.held'), true)
  const box = await p.locator('#pop').boundingBox()
  const arrow = await p.locator('#turnR').boundingBox()
  assert.ok(box.height >= 44 && box.width >= 44)
  assert.ok(arrow.x > box.x + box.width && arrow.x < box.x + box.width + 20)
  assert.equal((await p.innerText('#pop')).trim(), 'Hopp')
  const finger = { id: 2, x: box.x + box.width / 2, y: box.y + box.height / 2 }
  await send('touchStart', right, finger)
  await p.waitForTimeout(700)
  assert.equal(await p.evaluate(() => window.getSelection().toString()), '')
  await frame(2, 30)
  assert.equal(await p.isVisible('#tilt'), false)
  assert.equal(await p.getAttribute('#pop', 'data-state'), 'lift')
  assert.equal(await p.isVisible('#turnR.held'), true)
  // Chrome can coalesce the second thumb's move until the next paint.
  await p.evaluate(() => {
    window.moved = new Promise((resolve) =>
      document.getElementById('pop').addEventListener('pointermove', () => resolve(true), { once: true }),
    )
  })
  await send('touchMove', right, { ...finger, y: finger.y - 48 })
  await p.waitForFunction(() => window.moved, null, { polling: 30 })
  await frame(1, 20)
  assert.equal(await p.getAttribute('#pop', 'data-state'), 'lower')
  assert.equal(await p.isVisible('#turnR.held'), true)
  await send('touchCancel')
  await frame()
  assert.equal(await p.isVisible('#turnR.held'), false)
  assert.ok(['ground', 'air'].includes(await p.getAttribute('#pop', 'data-state')))
  await tap('#stop')
  await tap('#pauseMenu .back')
  for (const q of ['?hopp', '', '?fri=123456']) {
    await open(q)
    await tap('#drop')
    if (q === '?hopp') await p.locator('body[data-mode=run]').waitFor({ state: 'attached' })
    else await advanceCountdown(p)
    assert.equal(await frame(3), 'run')
    if (q.includes('fri')) {
      assert.equal(await frame(62, 100), 'run')
      await tap('#stop')
      await tap('#pauseVisual')
      await p.keyboard.press('Escape')
      await tap('#pauseMenu #bank')
    } else {
      for (let i = 0; i < 24 && (await frame(10)) !== 'result'; i++) {}
    }
    assert.equal(await frame(), 'result')
    await p.getByText(/Lagret · Mobiltest/).waitFor()
    if (q === '?hopp') {
      assert.ok(await p.isVisible('#marks'))
      assert.equal(await p.locator('#judges b').count(), 3)
      assert.equal(await p.locator('#judges s').count(), 2)
      const points = await p.textContent('#resultTitle')
      assert.match(points, /^\d+,\d p$/)
      assert.equal(await p.getAttribute('#resultTitle', 'data-count'), '– p')
      const delays = await p
        .locator('#pointsSplit > div, #judges > *')
        .evaluateAll((nodes) => nodes.map((n) => parseFloat(getComputedStyle(n).animationDelay)))
      const [distance, style, wind, ...marks] = delays
      const sequence = [distance, ...marks, style, wind]
      assert.ok(sequence.every((v, i) => !i || v > sequence[i - 1]))
      for (let i = 0; i < 12 && (await p.getAttribute('#resultTitle', 'data-count')) === '– p'; i++)
        await frame()
      const counting = await p.getAttribute('#resultTitle', 'data-count')
      assert.match(counting, /^\d+,\d p$/)
      assert.notEqual(counting, points)
      await frame(50)
      assert.equal(await p.getAttribute('#resultTitle', 'data-count'), null)
      assert.equal(await p.textContent('#resultTitle'), points)
    }
    await tap('#ranking')
    for (const period of ['day', 'week', 'all']) {
      await tap('[data-tab=' + period + ']')
      await p.locator('.row.mine').waitFor()
      assert.equal(await p.textContent('.row.mine span'), 'Mobiltest')
      if (q.startsWith('?fri=') && period !== 'day')
        assert.match(await p.textContent('.row.mine .mountainName'), / · 123456$/)
    }
    await tap('#board .x')
    await tap('#replay')
    await frame(5)
    await tap('#exitReplay')
    assert.equal(await frame(), 'result')
    await tap('#again')
    assert.equal(await frame(), 'ready')
    if (q === '') {
      await tap('#drop')
      await advanceCountdown(p)
      for (let i = 0; i < 24 && (await frame(10)) !== 'result'; i++) {}
      await p.getByText(/Dagens beste for Mobiltest står fortsatt/).waitFor()
      assert.equal(posts.length, 3)
    }
    await p.setViewportSize(q === '?hopp' ? { width: 844, height: 390 } : { width: 360, height: 740 })
  }
  assert.equal(posts.length, 4)
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await open('')
  await p.locator('#slider').evaluate((el) => {
    el.value = 4
    el.dispatchEvent(new Event('input'))
  })
  await tap('#drop')
  await advanceCountdown(p)
  for (let i = 0; i < 60 && (await frame()) !== 'coast'; i++) {}
  const first = parseInt(await p.textContent('#liveFall'))
  assert.ok(first > 0 && first < 273)
  assert.ok(!(await p.isVisible('#liveBonus')))
  await frame(33, 100)
  assert.ok(await p.isVisible('#liveBonus'))
  assert.match(await p.innerText('#liveAir'), /14 cm.*25 cm.*27 p/)
  assert.ok(parseInt(await p.textContent('#liveFall')) > first)
  await p.setViewportSize({ width: 568, height: 320 })
  await frame()
  const combo = await p.locator('#fallCombo').boundingBox()
  const skip = await p.locator('#exitReplay').boundingBox()
  assert.ok(combo.x + combo.width <= skip.x || combo.y + combo.height <= skip.y)
  await p.setViewportSize({ width: 360, height: 740 })
  for (let i = 0; i < 16 && (await frame(6)) !== 'result'; i++) {}
  assert.equal(await p.textContent('#liveFall'), '273 fallpoeng')
  assert.ok(!(await p.isVisible('#fallCombo')))
  await p.locator('#headBonus').waitFor()
  assert.equal(await p.textContent('#resultTitle'), '273 fallpoeng')
  assert.match(await p.textContent('#fallAir'), /14 cm.*25 cm.*27 p/)
  assert.equal(await p.locator('#results').evaluate((el) => el.getAnimations({ subtree: true }).length), 0)
  await tap('#fallRank')
  await p.locator('.row.mine').waitFor()
  assert.match(await p.textContent('.row.mine'), /273 p.*14 cm.*25 cm.*Hodestups/)
  await tap('#board .x')
  await tap('#fallReplay')
  await frame(3)
  await tap('#exitReplay')
  assert.equal(posts.length, 5)
  assert.deepEqual(errors, [])
  console.log(
    'Touch, multi-touch, cancellation, nickname, jump points, rankings, head-first bonus, reduced motion and replays passed',
  )
} finally {
  await browser.close()
  app.close()
}
