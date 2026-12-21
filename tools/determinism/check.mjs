/* global Bun */
// Replays every golden log in the current JavaScript runtime and compares
// with the pinned results (pinned under Node/V8). Runtime-neutral:
//   node tools/determinism/check.mjs [--det-math] [--lower [--det-pow]]
//   bun tools/determinism/check.mjs  [--det-math] [--lower [--det-pow]]
// --det-math  swap Math.sin/cos/exp/tanh/atan/atan2/acos/hypot for src/core/det-math.js
// --lower     compile ** to Math.pow (es2015 target) before running
// --det-pow   also swap Math.pow for det-math pow; with --lower that covers every **
// The browser variant is test/golden-engines.browser.mjs.
import { writeFileSync, mkdtempSync } from 'node:fs'
import { loadSuites } from './suites.mjs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const flag = (name) => process.argv.includes(name)
const options = { detMath: flag('--det-math'), detPow: flag('--det-pow') }
const lower = flag('--lower')
// Bun runs the same bundle as Node; build it with Node if rolldown's native
// binding is unavailable (pass a prebuilt file with --file).
const at = process.argv.indexOf('--file')
let file = at > 0 ? process.argv[at + 1] : null
if (!file) {
  const { bundle } = await import('./bundle.mjs')
  file = join(mkdtempSync(join(tmpdir(), 'golden-')), 'golden.mjs')
  writeFileSync(file, await bundle({ lower }))
}
const { run } = await import(pathToFileURL(file).href)
const report = await run(loadSuites(), options)
const engine =
  typeof Bun !== 'undefined'
    ? 'Bun ' + Bun.version + ' (JavaScriptCore)'
    : 'Node ' + process.version + ' (V8)'
const mode = [options.detMath && 'det-math', lower && 'lowered **', options.detPow && 'det-pow'].filter(
  Boolean,
)
console.log(
  engine +
    (mode.length ? ' [' + mode.join(', ') + ']' : '') +
    ' math ' +
    report.fingerprint +
    ': ' +
    report.summary,
)
for (const line of report.scores) console.log('  SCORE ' + line)
for (const line of report.mismatches) console.log('  ' + line)
if (flag('--hashes')) console.log(JSON.stringify(report.hashes, Object.keys(report.hashes).sort()))
process.exitCode = report.mismatches.length ? 1 : 0
