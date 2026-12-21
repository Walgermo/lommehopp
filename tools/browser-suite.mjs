// node tools/browser-suite.mjs [--shard 1/2] [--all] [--only name,...] [--out dir]
// Runs the browser checks listed in test/browser-suite.mjs one at a time (SwiftShader
// is single-GPU-context heavy; parallel runs only slow each other down) and writes a
// pass/fail/duration table to <out>/browser-suite.md, plus $GITHUB_STEP_SUMMARY in CI.
// --all also runs the quarantined checks (for surveys). Logs go to <out>/<name>.log.
import { spawn } from 'node:child_process'
import { appendFile, mkdir, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { allChecks, quarantine, suite } from '../test/browser-suite.mjs'

const args = process.argv.slice(2)
const flag = (name) => {
  const i = args.indexOf(name)
  return i < 0 ? undefined : args[i + 1]
}
const out = flag('--out') ?? 'artifacts/browser-suite'
const [shard, of] = (flag('--shard') ?? '1/1').split('/').map(Number)
const only = flag('--only')?.split(',')
let checks = suite.filter((c) => of === 1 || c.shard === shard)
if (args.includes('--all'))
  checks = [...checks, ...Object.keys(quarantine).map((file) => ({ file, quarantined: true }))]
if (only)
  checks = (await allChecks())
    .filter((file) => only.some((o) => file.includes(o)))
    .map((file) => suite.find((c) => c.file === file) ?? { file, skip: flag('--skip') })

await mkdir(out, { recursive: true })
const run = (check) =>
  new Promise((resolve) => {
    const started = Date.now()
    const node = check.file.endsWith('.browser.mjs')
      ? [
          '--test',
          '--test-concurrency=1',
          ...(check.skip ? ['--test-skip-pattern=' + check.skip] : []),
          check.file,
        ]
      : [check.file]
    const child = spawn(process.execPath, node, {
      env: { ...process.env, ...check.env },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let log = ''
    child.stdout.on('data', (d) => (log += d))
    child.stderr.on('data', (d) => (log += d))
    const timer = setTimeout(() => child.kill('SIGKILL'), check.timeout ?? 8 * 60e3)
    child.on('close', async (code, signal) => {
      clearTimeout(timer)
      const seconds = (Date.now() - started) / 1000
      await writeFile(join(out, basename(check.file) + '.log'), log)
      resolve({
        ...check,
        ok: code === 0,
        status: signal ? 'timeout' : code === 0 ? 'pass' : 'fail',
        seconds,
        log,
      })
    })
  })

const results = []
for (const check of checks) {
  const result = await run(check)
  results.push(result)
  console.log(`${result.status.padEnd(7)} ${result.seconds.toFixed(1).padStart(6)} s  ${check.file}`)
  if (!result.ok)
    console.log(
      result.log
        .split('\n')
        .filter((l) => /not ok|Error|error|✗|fail/i.test(l))
        .slice(0, 12)
        .join('\n'),
    )
}
const total = results.reduce((s, r) => s + r.seconds, 0)
const table = [
  `| check | result | seconds |`,
  `| --- | --- | ---: |`,
  ...results.map(
    (r) => `| ${r.file}${r.quarantined ? ' (quarantined)' : ''} | ${r.status} | ${r.seconds.toFixed(1)} |`,
  ),
  `| total | ${results.filter((r) => r.ok).length}/${results.length} pass | ${total.toFixed(0)} |`,
].join('\n')
await writeFile(join(out, 'browser-suite.md'), table + '\n')
await writeFile(
  join(out, 'browser-suite.json'),
  JSON.stringify(
    results.map(({ log, ...r }) => r),
    null,
    1,
  ),
)
if (process.env.GITHUB_STEP_SUMMARY)
  await appendFile(process.env.GITHUB_STEP_SUMMARY, `### Browser checks ${shard}/${of}\n\n${table}\n`)
console.log('\n' + table)
process.exitCode = results.some((r) => !r.ok && !r.quarantined) ? 1 : 0
