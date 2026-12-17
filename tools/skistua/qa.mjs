import { chromium, webkit } from 'playwright'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import fs from 'node:fs'
const url = pathToFileURL(process.cwd() + '/Skihopperbyggeren.html').href + '#inspect'
for (const mobile of [false, true]) {
  const browser = mobile ? await webkit.launch() : await chromium.launch({ channel: 'chrome' })
  try {
    const p = await browser.newPage({
      viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
      isMobile: mobile,
      hasTouch: mobile,
    })
    p.setDefaultTimeout(5500)
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('console', (m) => {
      if (m.type() === 'error') console.log(m.text().slice(0, 200))
    })
    await p.addInitScript(() => {
      window.shots = []
      const run = AudioBufferSourceNode.prototype.start
      AudioBufferSourceNode.prototype.start = function (...args) {
        window.shots.push([this.buffer.duration, this.context.state, this.context.currentTime])
        return run.apply(this, args)
      }
    })
    await p.goto(url)
    const state = () => p.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__)
    const shots = () => p.evaluate(() => window.shots)
    const act = async (q) => (mobile ? p.tap(q) : p.click(q))
    await p.waitForFunction(() => window.__THREE_GAME_DIAGNOSTICS__)
    const start = await state()
    await p.waitForTimeout(400)
    assert.ok((await state()).angle < start.angle)
    assert.equal((await shots()).length, 0)
    assert.ok(await p.evaluate(() => document.getElementById('dusk').paused))
    await act('#motor')
    await p.waitForFunction(() => {
      const song = document.getElementById('dusk')
      return !song.paused && song.loop && song.currentTime > 12.88
    })
    await p.waitForTimeout(150)
    const frozen = await state()
    assert.equal(frozen.spin, false)
    await p.waitForTimeout(300)
    assert.equal(frozen.angle, (await state()).angle)
    await act('#light')
    await p.waitForTimeout(650)
    for (const i of [3, 4, 5, 6, 7]) {
      await act('#tabs button:nth-child(' + i + ')')
      await act('#styles button:last-child')
    }
    await act('#colors button:nth-child(2)')
    await p.waitForTimeout(140)
    console.log('equipped', mobile, await state())
    await p.screenshot({ path: mobile ? 'cool-mobile.jpg' : 'cool-desktop.jpg', quality: 91 })
    const before = (await shots()).length
    await act('#try')
    await p.waitForTimeout(280)
    const hits = (await shots()).slice(before + 1)
    console.log('landings', hits)
    assert.ok(hits.length >= 1 && hits[0][1] === 'running')
    const beforeSave = (await shots()).length
    await act('#keep')
    await p.waitForTimeout(250)
    assert.equal((await shots()).length, beforeSave + 1)
    await act('#audio')
    const muted = (await shots()).length
    await act('#try')
    await p.waitForTimeout(500)
    await act('#motor')
    assert.equal((await shots()).length, muted)
    assert.ok(await p.evaluate(() => !document.getElementById('dusk').paused))
    await act('#music')
    await p.waitForFunction(() => document.getElementById('dusk').paused)
    await p.reload()
    await p.waitForFunction(() => window.__THREE_GAME_DIAGNOSTICS__)
    assert.equal(await p.getAttribute('#audio', 'aria-pressed'), 'false')
    assert.equal(await p.getAttribute('#music', 'aria-pressed'), 'false')
    assert.equal(await p.textContent('#count'), '1 / 3')
    await act('#show')
    await act('#slots button')
    assert.equal((await shots()).length, 0)
    await act('#audio')
    await act('#next')
    assert.ok((await shots()).length > 0)
    assert.ok(await p.evaluate(() => document.getElementById('dusk').paused))
    await act('#music')
    await p.waitForFunction(() => !document.getElementById('dusk').paused)
    await p.emulateMedia({ reducedMotion: 'reduce' })
    await p.waitForTimeout(190)
    assert.equal((await state()).spin, false)
    for (const [width, height] of [
      [320, 550],
      [360, 690],
      [667, 375],
      [844, 390],
      [920, 694],
      [1024, 768],
      [1280, 720],
      [1600, 900],
    ]) {
      await p.setViewportSize({ width, height })
      await p.waitForTimeout(80)
      const bugs = await p.evaluate(() => {
        const controls = [...document.querySelectorAll('#studio button')].filter(
          (b) => b.offsetWidth && !b.closest('dialog'),
        )
        const bad = controls
          .filter((b) => b.scrollWidth > b.clientWidth + 1 || b.offsetHeight < 40)
          .map((b) => b.textContent)
        const rect = (b) => b.getBoundingClientRect()
        const a = rect(document.querySelector('#try')),
          b = rect(document.querySelector('#motor'))
        if (a.top < b.bottom && a.right > b.left && a.left < b.right && a.bottom > b.top) bad.push('overlap')
        if (rect(document.querySelector('.brand')).right > rect(document.querySelector('#music')).left)
          bad.push('brand')
        if (document.documentElement.scrollWidth > innerWidth) bad.push('overflow')
        return bad
      })
      assert.deepEqual(bugs, [], 'layout ' + width + ' ' + bugs.join())
    }
    assert.deepEqual(errors, [])
    console.log('PASS', mobile)
  } finally {
    await browser.close()
  }
}
