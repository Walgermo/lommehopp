// npm run check [-- --update]
// Type-checks the files listed in jsconfig.json with `tsc --noEmit` (checkJs) and holds
// the line: errors already in types/tsc-baseline.txt are tolerated, new ones fail. Fixing
// an error and running with --update shrinks the baseline; it must never grow silently.
// Entries are "file: TSxxxx message" without line numbers, so edits elsewhere in a file
// do not churn the baseline. Widen jsconfig.json "include" module by module.
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const baselineFile = new URL('../types/tsc-baseline.txt', import.meta.url)
const tsc = fileURLToPath(new URL('../node_modules/.bin/tsc', import.meta.url))
const run = spawnSync(tsc, ['-p', 'jsconfig.json', '--pretty', 'false'], {
  cwd: new URL('..', import.meta.url),
  encoding: 'utf8',
})
if (run.error || (run.status !== 0 && !/error TS/.test(run.stdout))) {
  console.error(run.error ?? run.stderr ?? run.stdout)
  process.exit(2)
}
const found = run.stdout
  .split('\n')
  .map((line) => line.match(/^(.+?)\(\d+,\d+\): error (TS\d+): (.*)$/))
  .filter(Boolean)
  .map(([, file, code, message]) => `${file}: ${code} ${message}`)
  .sort()

if (process.argv.includes('--update')) {
  writeFileSync(baselineFile, found.join('\n') + '\n')
  console.log(`types/tsc-baseline.txt: ${found.length} known errors`)
  process.exit(0)
}

const known = readFileSync(baselineFile, 'utf8').split('\n').filter(Boolean)
const left = [...known]
const added = []
for (const error of found) {
  const i = left.indexOf(error)
  if (i >= 0) left.splice(i, 1)
  else added.push(error)
}
const lines = run.stdout.split('\n')
for (const error of added) {
  const [file, rest] = error.split(/: (?=TS\d)/)
  console.error(lines.find((l) => l.startsWith(file + '(') && l.includes(rest.slice(0, 6) + ':')) ?? error)
}
console.log(
  `tsc: ${found.length} errors, ${known.length} in baseline, ${added.length} new, ${left.length} fixed` +
    (left.length ? ' (run `npm run check -- --update` to shrink the baseline)' : ''),
)
process.exitCode = added.length ? 1 : 0
