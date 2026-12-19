import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { waitForGameReady, playtestReady } from '../tools/playtest-ready.mjs'

test('ready harness waits on window.__GAME__.ready without launching a browser', async () => {
  const source = await readFile(new URL('../tools/playtest-ready.mjs', import.meta.url), 'utf8')
  assert.match(source, /window\.__GAME__\?\.ready === true/)
  assert.equal(typeof waitForGameReady, 'function')
  assert.equal(typeof playtestReady, 'function')

  let waited = null
  const page = {
    async waitForFunction(fn, _arg, opts) {
      waited = { fn: String(fn), timeout: opts.timeout }
    },
    async evaluate() {
      return { mode: 'alpine', ready: true, debug: false, state: { tick: 1 }, camera: null, scenes: [] }
    },
  }
  const snap = await waitForGameReady(page, 1200)
  assert.match(waited.fn, /__GAME__/)
  assert.equal(waited.timeout, 1200)
  assert.equal(snap.ready, true)
})

test('optional browser ready pass stays off the default GPU-free test path', { skip: process.env.PLAYTEST_BROWSER !== '1' }, async () => {
  const results = await playtestReady(['/?grafikk=kvalitet&vaer=sol'])
  assert.equal(results[0].ready, true)
})
