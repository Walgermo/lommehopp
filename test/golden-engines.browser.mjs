// Cross-engine determinism: replay every golden log inside real browser
// engines and compare with the Node pins. Firefox (SpiderMonkey) and WebKit
// (JavaScriptCore) need `npx playwright install firefox webkit`; missing
// engines are skipped. Each engine runs twice:
//  - native Math: bit differences are reported (they exist today, see
//    docs/DETERMINISM.md); every score, time and outcome must match;
//  - src/core/det-math.js with ** lowered to Math.pow: every engine must
//    produce exactly the state hashes Node produces in the same mode.
// node --test test/golden-engines.browser.mjs   (see docs/DETERMINISM.md)
import test from 'node:test'
import assert from 'node:assert/strict'
import { writeFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium, firefox, webkit } from 'playwright'
import { bundle } from '../tools/determinism/bundle.mjs'
import { loadSuites } from '../tools/determinism/suites.mjs'

const suites = loadSuites()
const plain = await bundle()
const lowered = await bundle({ lower: true })
// Node's own result for the deterministic mode (this process only).
const file = join(mkdtempSync(join(tmpdir(), 'golden-')), 'golden.mjs')
writeFileSync(file, lowered)
const reference = await (await import(pathToFileURL(file).href)).run(suites, { detMath: true, detPow: true })

async function replayIn(browser, code, options) {
  const page = await browser.newPage()
  try {
    await page.setContent('<!doctype html><title>golden</title>')
    return await page.evaluate(
      async ([code, suites, options]) => {
        const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))
        const { run } = await import(url)
        return run(suites, options)
      },
      [code, suites, options],
    )
  } finally {
    await page.close()
  }
}

const engines = [
  ['chromium', () => chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch())],
  ['firefox', () => firefox.launch()],
  ['webkit', () => webkit.launch()],
]
for (const [name, launch] of engines)
  test('Golden-logger i ' + name, async (t) => {
    let browser
    try {
      browser = await launch()
    } catch (error) {
      t.skip(name + ' is not installed: ' + error.message.split('\n')[0])
      return
    }
    t.after(() => browser.close())
    const version = browser.version()
    const native = await replayIn(browser, plain, {})
    t.diagnostic(`${name} ${version} native, math ${native.fingerprint}: ${native.summary}`)
    for (const line of native.mismatches.slice(0, 6)) t.diagnostic('  ' + line)
    assert.deepEqual(native.scores, [], 'a score, time or outcome differs from Node')
    const det = await replayIn(browser, lowered, { detMath: true, detPow: true })
    t.diagnostic(
      `${name} with det-math: ${Object.keys(det.hashes).filter((k) => det.hashes[k] === reference.hashes[k]).length}/${det.runs} state hashes equal Node's`,
    )
    assert.deepEqual(det.hashes, reference.hashes)
  })
