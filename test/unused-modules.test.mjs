// Every file under src/ must be reachable from a page or a server entry point.
// Walks static imports, literal dynamic imports, CSS @import/url() and ?raw/?url
// imports from the HTML pages and the server-side *.mjs files. A file nobody
// loads is dead code: delete it, or add it to `allowed` with the reason it stays.
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, extname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

// Reachable only through tests or tools, or loaded in a way the walk cannot see.
const allowed = {
  'src/core/det-math.js':
    'Opt-in cross-engine deterministic maths; loaded by the determinism tools and tests until the physics version switch in docs/DETERMINISM.md.',
  'src/core/state-hash.js': 'State fingerprint used by the golden replay tests and tools/determinism.',
  'src/gpu/three-addons.js':
    'Staged three/addons re-exports, about to be adopted by the renderer (tested in three-addons.test.mjs).',
  'src/rush/snow-light.js':
    'Only test/rush-snow-light.browser.mjs imports it (GLSL-era string snippets); no page loads it. Dead-code candidate for the Fjordrush owner.',
}

const pages = readdirSync(root).filter((f) => f.endsWith('.html'))
const servers = [
  ...readdirSync(root).filter((f) => f.endsWith('.mjs')),
  ...readdirSync(join(root, 'api')).map((f) => 'api/' + f),
]

function walk(dir) {
  return readdirSync(join(root, dir)).flatMap((f) => {
    const path = dir + '/' + f
    return statSync(join(root, path)).isDirectory() ? walk(path) : [path]
  })
}

const specifiers = (source, ext) => {
  const found = []
  const add = (re) => {
    for (const m of source.matchAll(re)) found.push(m[1])
  }
  if (ext === '.html') {
    add(/<script[^>]*\bsrc="([^"]+)"/g)
    add(/<link[^>]*\bhref="([^"]+)"/g)
  } else if (ext === '.css') {
    add(/@import\s+(?:url\()?['"]([^'"]+)['"]/g)
    add(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)
  } else {
    add(/(?:^|[;\s])import\s+(?:[^'"`;]*?\s+from\s+)?['"]([^'"]+)['"]/g)
    add(/(?:^|[;\s])export\s+(?:\*|\{[^}]*\})\s+from\s+['"]([^'"]+)['"]/g)
    add(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)
    add(/new URL\(\s*['"](\.{1,2}\/[^'"]+)['"],\s*import\.meta\.url/g)
  }
  return found
}

function target(from, spec) {
  const bare = spec.split(/[?#]/)[0]
  if (!bare || /^(?:[a-z]+:|\/\/|data:)/i.test(bare)) return null
  if (!bare.startsWith('.') && !bare.startsWith('/')) return null // package
  const path = bare.startsWith('/') ? join(root, bare) : resolve(dirname(join(root, from)), bare)
  for (const candidate of [path, path + '.js', path + '/index.js']) {
    if (existsSync(candidate) && statSync(candidate).isFile())
      return relative(root, candidate).replaceAll('\\', '/')
  }
  return null
}

export function reachable() {
  const seen = new Set()
  const queue = [...pages, ...servers]
  while (queue.length) {
    const file = queue.pop()
    if (seen.has(file)) continue
    seen.add(file)
    const ext = extname(file)
    if (!['.html', '.js', '.mjs', '.css'].includes(ext)) continue
    const source = readFileSync(join(root, file), 'utf8')
    for (const spec of specifiers(source, ext)) {
      const next = target(file, spec)
      if (next && !seen.has(next)) queue.push(next)
    }
  }
  return seen
}

test('every file under src/ is loaded by a page or the server', () => {
  const seen = reachable()
  const unused = walk('src').filter((f) => !f.endsWith('.md') && !seen.has(f) && !allowed[f])
  assert.deepEqual(
    unused,
    [],
    'Unreferenced source files (delete them or allowlist with a reason in this test)',
  )
})

test('the allowlist only names files that exist and are otherwise unused', () => {
  const seen = reachable()
  for (const file of Object.keys(allowed)) {
    assert.ok(existsSync(join(root, file)), file + ' no longer exists: drop it from the allowlist')
    assert.ok(!seen.has(file), file + ' is now imported: drop it from the allowlist')
  }
})
