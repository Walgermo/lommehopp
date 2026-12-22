/* global __press, __pad, __keys */
// Drives real pages with a mocked navigator.getGamepads (no physical pad here).
import assert from 'node:assert/strict'
import test from 'node:test'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { build } from 'vite'
import { createApp } from '../server.mjs'

function mockPad() {
  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }))
  window.__pad = {
    index: 0,
    id: 'Mock pad',
    mapping: 'standard',
    connected: true,
    axes: [0, 0, 0, 0],
    buttons,
    vibrationActuator: {
      playEffect: (...args) => {
        ;(window.__rumbles ??= []).push(args)
        return Promise.resolve('complete')
      },
    },
  }
  navigator.getGamepads = () => [window.__pad]
  const index = { a: 0, b: 1, x: 2, y: 3, start: 9, up: 12, down: 13, left: 14, right: 15 }
  window.__press = (name, down) => (window.__pad.buttons[index[name]] = { pressed: down, value: +down })
  window.__keys = []
  addEventListener('keydown', (e) => window.__keys.push(e.code), true)
  Object.assign(localStorage, { nick: 'Ski', sound: 'off' })
}

// Software rendering on a hosted runner draws these pages at a few frames a second.
const SLOW = { timeout: 120000 }
// Page errors go to the log, so a wait that times out on CI shows why.
const report = (page) => {
  page.on('pageerror', (error) => console.error('[page error]', error.message))
  page.on('console', (message) => message.type() === 'error' && console.error('[console]', message.text()))
}

test('a standard gamepad plays, pauses and navigates menus in each mode', async (t) => {
  const dist = await mkdtemp(join(tmpdir(), 'gamepad-'))
  t.after(() => rm(dist, { recursive: true, force: true }))
  await build({ envDir: false, logLevel: 'error', build: { outDir: dist } })
  const server = createApp({ dbPath: ':memory:', dist })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] })
  t.after(() => browser.close())
  const origin = 'http://127.0.0.1:' + server.address().port

  await t.test('krasj: A drops, the stick steers, Start pauses and B resumes', async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'nb-NO' })
    report(page)
    await page.addInitScript(mockPad)
    await page.goto(origin + '/krasj.html?debug=1&renderer=webgl')
    await page.waitForFunction(() => window.__GAME__?.ready, null, { timeout: 120000 })
    const tap = async (name) => {
      await page.evaluate((n) => __press(n, true), name)
      await page.waitForTimeout(150)
      await page.evaluate((n) => __press(n, false), name)
      await page.waitForTimeout(150)
    }
    await tap('a')
    await page.waitForFunction(() => __GAME__.state.playMode === 'run', null, SLOW)
    await page.evaluate(() => (__pad.axes[0] = -0.9))
    await page.waitForFunction(() => __GAME__.state.vx < -1, null, { timeout: 60000 })
    await page.evaluate(() => (__pad.axes[0] = 0))
    assert.equal(await page.evaluate(() => document.documentElement.dataset.input), 'gamepad')
    await tap('start')
    await page.waitForFunction(() => __GAME__.state.playMode === 'paused', null, SLOW)
    assert.match(await page.textContent('.inputLegend'), /Tilbake/)
    await tap('down')
    assert.notEqual(await page.evaluate(() => document.activeElement?.id), 'resume')
    await tap('b')
    await page.waitForFunction(() => __GAME__.state.playMode === 'run', null, SLOW)
    const keys = await page.evaluate(() => __keys)
    assert.deepEqual(keys, ['Space', 'ArrowLeft', 'Escape', 'Escape'])
    await page.close()
  })

  await t.test('main game: the stick places the start gate in analogue steps', async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'nb-NO' })
    report(page)
    await page.addInitScript(mockPad)
    await page.goto(origin + '/?debug=1&renderer=webgl')
    await page.waitForFunction(() => document.getElementById('loading')?.hidden, null, { timeout: 300000 })
    await page.evaluate(() => {
      __press('a', true)
    })
    await page.waitForTimeout(200)
    await page.evaluate(() => __press('a', false))
    await page.waitForFunction(() => document.querySelector('dialog:modal')?.id === 'modePicker', null, SLOW)
    // The pad is polled once per frame: the next press must not land before the release is seen.
    await page.waitForTimeout(150)
    // A on the focused card (this mode) closes the picker to the start gate.
    await page.evaluate(() => __press('a', true))
    await page.waitForTimeout(200)
    await page.evaluate(() => __press('a', false))
    await page.waitForFunction(
      () => !document.querySelector('dialog:modal') && document.getElementById('welcome').hidden,
      null,
      SLOW,
    )
    const before = await page.evaluate(() => __GAME__.state.x)
    await page.evaluate(() => (__pad.axes[0] = 0.4))
    await page.waitForTimeout(1500)
    await page.evaluate(() => (__pad.axes[0] = 0))
    const after = await page.evaluate(() => __GAME__.state.x)
    assert.ok(after > before, before + ' → ' + after)
    // The stick never pressed an arrow key in an analogue mode.
    assert.ok(!(await page.evaluate(() => __keys)).includes('ArrowRight'))
    await page.close()
  })
})
