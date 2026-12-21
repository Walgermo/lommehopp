// node tools/math-audit.mjs
// Lists the Math functions reachable from each simulation entry point (the
// modules the score verifier and Fjordrush rooms replay). Functions outside the
// IEEE-exact set (+ - * / sqrt, abs, min, max, floor, ...) may differ in the
// last bit between JavaScript engines. See docs/DETERMINISM.md.
import { readFileSync, existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const entries = {
  Fjellside: 'src/physics.js',
  'Ragdoll fall': 'fall-score.mjs',
  Hoppbakke: 'src/jump.js',
  'Frikjøring/Tur': 'src/freeride.js',
  'Tur terrain': 'src/wild.js',
  Triksparken: 'src/park/physics.js',
  Vannsklie: 'src/pond/physics.js',
  Krasj: 'src/krasj/physics.js',
  'Krasj (legacy)': 'src/krasj/legacy/physics.js',
  Hytta: 'src/krasj/hytta/physics.js',
  Fjordrush: 'src/rush/race.js',
  'Fjordrush course': 'src/rush/course.js',
}
// Correctly rounded by IEEE 754 / ECMAScript in every engine.
export const EXACT = new Set([
  'abs',
  'min',
  'max',
  'floor',
  'ceil',
  'round',
  'trunc',
  'sign',
  'sqrt',
  'fround',
  'imul',
  'clz32',
  'PI',
  'E',
  'SQRT2',
  'SQRT1_2',
  'LN2',
  'LN10',
  'LOG2E',
  'LOG10E',
])

function walk(file, seen = new Set()) {
  if (seen.has(file) || !existsSync(file) || !/\.(m?js)$/.test(file)) return seen
  seen.add(file)
  const text = readFileSync(file, 'utf8')
  for (const [, spec] of text.matchAll(/(?:import|export)[^'"]*?from\s*['"]([^'"]+)['"]/g))
    if (spec.startsWith('.')) walk(resolve(dirname(file), spec), seen)
  return seen
}
export function mathUse(file) {
  const text = readFileSync(file, 'utf8').replace(/\/\/.*$/gm, '')
  const used = new Map()
  const add = (fn, n = 1) => used.set(fn, (used.get(fn) ?? 0) + n)
  for (const [, fn] of text.matchAll(/\bMath\.([a-zA-Z0-9_]+)/g)) add(fn)
  // The exponent operator goes through the engine's pow().
  const powers = [...text.matchAll(/\*\*(?!=)/g)].length
  if (powers) add('**', powers)
  // const { sin, cos: c } = Math, then count bare calls.
  for (const [, list] of text.matchAll(/\{([^}]*)\}\s*=\s*Math\b/g))
    for (const part of list.split(',')) {
      const [name, alias = name] = part.split(':').map((s) => s.trim())
      if (!name) continue
      const calls = [...text.matchAll(new RegExp('(?<![.\\w])' + alias + '\\s*\\(', 'g'))].length
      if (calls) add(name, calls)
    }
  return used
}

const rows = []
for (const [mode, entry] of Object.entries(entries)) {
  const files = walk(resolve(root, entry))
  const total = new Map()
  for (const f of files) for (const [fn, n] of mathUse(f)) total.set(fn, (total.get(fn) ?? 0) + n)
  const risky = [...total].filter(([fn]) => !EXACT.has(fn)).sort((a, b) => b[1] - a[1])
  rows.push([mode, files.size, risky.map(([fn, n]) => fn + '×' + n).join(' ')])
}
console.log('| Mode | modules | non-exact Math calls (static count) |\n|---|---|---|')
for (const [mode, n, list] of rows) console.log(`| ${mode} | ${n} | ${list} |`)
console.log(
  '\nThe ragdoll also reaches three.js (Vector3, Quaternion, Matrix4, Euler), which adds sin, cos and',
)
console.log('acos (Quaternion.angleTo) from node_modules/three; package imports are not walked here.')
