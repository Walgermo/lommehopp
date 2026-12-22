// npm run verify [-- --quick]
// Every check of this repository in one command, on this machine: unit tests, static checks,
// one build, then the browser checks and the visual regression suite on that build.
// A failing stage does not stop the rest; the table at the end lists them all and the exit
// code is 1 if any failed. Without a build the two browser stages are skipped, never run on
// an old dist/. --quick stops after the build: the part GitHub runs by itself.
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
const stages = [
  { name: 'test', run: [npm, 'test'] },
  { name: 'check', run: [npm, 'run', 'check'] },
  { name: 'build', run: [npm, 'run', 'build'] },
  {
    name: 'browser',
    run: [process.execPath, 'tools/browser-suite.mjs'],
    slow: true,
  },
  { name: 'visual', run: [process.execPath, 'tools/visual.mjs'], slow: true },
]
const quick = process.argv.includes('--quick')
const cwd = fileURLToPath(new URL('..', import.meta.url))
const results = []
for (const { name, run, slow } of stages) {
  if (slow && quick) continue
  if (slow && results.some((r) => r.name === 'build' && r.status !== 'pass')) {
    results.push({ name, status: 'skipped (no build)', seconds: 0 })
    continue
  }
  console.log(`\n=== ${name}: ${run.slice(1).join(' ')}`)
  const started = Date.now()
  const { status, error } = spawnSync(run[0], run.slice(1), {
    cwd,
    stdio: 'inherit',
  })
  if (error) console.error(error.message)
  results.push({
    name,
    status: status === 0 ? 'pass' : 'FAIL',
    seconds: (Date.now() - started) / 1000,
  })
}

const total = results.reduce((s, r) => s + r.seconds, 0)
const passed = results.filter((r) => r.status === 'pass').length
console.log('\n| stage | result | seconds |\n| --- | --- | ---: |')
for (const r of results) console.log(`| ${r.name} | ${r.status} | ${r.seconds.toFixed(1)} |`)
console.log(`| total | ${passed}/${results.length} pass | ${total.toFixed(0)} |`)
process.exitCode = passed === results.length ? 0 : 1
