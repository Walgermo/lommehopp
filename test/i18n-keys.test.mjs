// English uses the Norwegian source text as the key (src/i18n.js). These tests keep the
// dictionaries in step with the code: every literal t()/tr() key and every static HTML
// text or translatable attribute must have an English entry, and every entry must still
// be used somewhere. New keys only need an entry in the right en.json to pass.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const read = (file) => readFileSync(join(root, file), 'utf8')

// Each page sees the shared dictionary plus the extras it passes to translatePage().
// A dictionary is a JSON file or `module#export` for the inline ones in park and pond.
const shared = 'src/en.json'
const extras = {
  'src/rush/': 'src/rush/en.json',
  'src/krasj/': 'src/krasj/en.json',
  'src/park/': 'src/park/coach.js#english',
  'src/pond/': 'src/pond/tour.js#tourWords',
}
// hytta.html is left out: Hytta picks Norwegian or English inline (say(no, en)), not via translatePage.
const pages = {
  'index.html': [shared],
  'spillguide.html': [shared, 'src/guide-en.json'],
  'triksparken.html': [shared, extras['src/park/']],
  'vannsklie.html': [shared, extras['src/pond/']],
  'krasj.html': [shared, extras['src/krasj/']],
  'fjordrush.html': [shared, extras['src/rush/']],
}
const dictionaries = [...new Set(Object.values(pages).flat())]
const loaded = Object.fromEntries(
  await Promise.all(
    dictionaries.map(async (d) => {
      const [file, name] = d.split('#')
      return [d, name ? (await import(join(root, file)))[name] : JSON.parse(read(file))]
    }),
  ),
)
const json = (d) => loaded[d]

// Text that reads the same in English: names, units and symbols.
const same = new Set([
  'Lommehopp',
  'Fjordrush',
  'Hytta',
  'Krasj',
  'GitHub',
  'Fjellside',
  'Hoppbakke',
  'Frikjøring',
  'Triksparken',
  'Vannsklie',
  'Skistua',
  'LOMMEHOPP',
  'Granskaret',
  'Stian W.',
  'Solo',
  'Pause',
  'Start',
  'Esc',
  'Space',
  'Auto',
  'Ultra',
  'Fjord',
  'rush',
  'GitHub · Open Source',
  'BETA 1.0',
  'Fjordrush · Lommehopp',
])

// Entries whose key the code composes at run time, so it never appears literally.
const composed = {
  'Baklengs salto': 'src/park/physics.js describe()',
  'Forlengs salto': 'src/park/physics.js describe()',
  'Dobbel baklengs salto': 'src/park/physics.js describe()',
  'Dobbel forlengs salto': 'src/park/physics.js describe()',
  'Trippel baklengs salto': 'src/park/physics.js describe()',
  'Trippel forlengs salto': 'src/park/physics.js describe()',
  'Runden i Triksparken kunne ikke bekreftes.': 'server.mjs Rejection with the course title',
  'Runden i Vannsklie kunne ikke bekreftes.': 'server.mjs Rejection with the course title',
  'Ugyldig varighet i Triksparken.': 'server.mjs Rejection with the course title',
  'Ugyldig varighet i Vannsklie.': 'server.mjs Rejection with the course title',
  'Triksparken har ingen duellkort.': 'server.mjs Rejection with the course title',
  'Vannsklie har ingen duellkort.': 'server.mjs Rejection with the course title',
}

const words = (text) => /\p{L}{2}/u.test(text) && !same.has(text)
const normal = (text) =>
  text
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\s+/g, ' ')
    .trim()

function walk(dir) {
  return readdirSync(join(root, dir)).flatMap((f) => {
    const path = dir + '/' + f
    return statSync(join(root, path)).isDirectory() ? walk(path) : [path]
  })
}
// src/krasj/legacy/ keeps the original Krasj film format alive and is excluded from i18n.
const sources = walk('src').filter((f) => /\.(js|html)$/.test(f) && !f.startsWith('src/krasj/legacy/'))
const htmlFiles = Object.keys(pages)
// Server messages reach the player through t(error.message), so the server is part of the corpus.
const servers = [
  ...readdirSync(root).filter((f) => f.endsWith('.mjs')),
  ...readdirSync(join(root, 'api')).map((f) => 'api/' + f),
]

/** Literal first arguments of t(...) / tr(...), with the file they occur in. */
export function callKeys() {
  const keys = []
  for (const file of sources) {
    const source = read(file)
    // Only calls to src/i18n.js's t, under whatever local name the file imports it.
    const names = [...source.matchAll(/import\s*\{([^}]*)\}\s*from\s*['"][./]*i18n\.js['"]/g)].flatMap((m) =>
      m[1]
        .split(',')
        .map((s) => s.trim().match(/^t(?:\s+as\s+(\w+))?$/))
        .filter(Boolean)
        .map((m) => m[1] ?? 't'),
    )
    if (file === 'src/i18n.js') names.push('t')
    if (!names.length) continue
    const call = new RegExp(
      `(?<![\\w.$])(?:${names.join('|')})\\(\\s*(?:'((?:[^'\\\\\\n]|\\\\.)*)'|"((?:[^"\\\\\\n]|\\\\.)*)"|\`((?:[^\`\\\\$]|\\\\.)*)\`)`,
      'g',
    )
    for (const m of source.matchAll(call)) {
      const raw = m[1] ?? m[2] ?? m[3]
      keys.push({ file, key: raw.replace(/\\(['"`\\])/g, '$1').replace(/\\n/g, '\n') })
    }
  }
  return keys
}

/** Static text nodes and translatable attributes in an HTML page, as translatePage() sees them. */
export function pageKeys(html) {
  const keys = []
  const body = html
    .replace(/<!--[\s\S]*?-->|<!doctype[^>]*>/gi, '')
    .replace(/<(script|style|noscript)\b[\s\S]*?<\/\1\s*>/gi, '')
  const attributes = ['aria-label', 'aria-description', 'aria-valuetext', 'title', 'alt', 'placeholder']
  const voids = new Set([
    'area',
    'base',
    'br',
    'col',
    'embed',
    'hr',
    'img',
    'input',
    'link',
    'meta',
    'source',
    'track',
    'wbr',
  ])
  const stack = []
  const token = /<(\/?)([a-zA-Z][\w-]*)([^>]*?)(\/?)>|([^<]+)/g
  for (const [, close, tag, attrs, selfClose, text] of body.matchAll(token)) {
    const hidden = stack.some((s) => s.no)
    if (text !== undefined) {
      const key = normal(text)
      if (!hidden && key) keys.push(key)
      continue
    }
    const name = tag.toLowerCase()
    if (close) {
      const i = stack.findLastIndex((s) => s.name === name)
      if (i >= 0) stack.length = i
      continue
    }
    const no = /\btranslate="no"/.test(attrs)
    if (!hidden && !no) {
      for (const [, attr, value] of attrs.matchAll(/([\w-]+)="([^"]*)"/g)) {
        if (attributes.includes(attr) && normal(value)) keys.push(normal(value))
      }
    }
    if (name === 'title' && !hidden) {
      // <title> text is matched like a text node through the token loop.
    }
    if (!voids.has(name) && !selfClose) stack.push({ name, no })
  }
  return keys
}

function dictionaryFor(file) {
  const extra = Object.entries(extras).find(([prefix]) => file.startsWith(prefix))
  return new Set([shared, ...(extra ? [extra[1]] : [])].flatMap((d) => Object.keys(json(d))))
}

test('every literal t()/tr() key has an English entry', () => {
  const missing = callKeys()
    .filter(({ key }) => words(key))
    .filter(({ file, key }) => !dictionaryFor(file).has(key))
    .map(({ file, key }) => file + ': ' + key)
  assert.deepEqual([...new Set(missing)], [], 'Add these to the matching en.json')
})

test('every static text and translatable attribute in the HTML pages has an English entry', () => {
  const missing = []
  for (const [page, dicts] of Object.entries(pages)) {
    const known = new Set(dicts.flatMap((d) => Object.keys(json(d))))
    for (const key of pageKeys(read(page))) if (words(key) && !known.has(key)) missing.push(page + ': ' + key)
  }
  assert.deepEqual(
    [...new Set(missing)],
    [],
    'Add these to the matching en.json, or mark the element translate="no"',
  )
})

test('every English entry is still used by the code or a page', () => {
  const corpus = normal(
    [...sources, ...htmlFiles, 'hytta.html', ...servers]
      .map((f) => read(f).replace(/\\(['"`\\])/g, '$1'))
      .join('\n'),
  )
  const unused = []
  for (const dict of dictionaries) {
    for (const key of Object.keys(json(dict))) {
      if (composed[key]) continue
      // A key with {0} placeholders may be split around them in templates; look for each literal part.
      const parts = normal(key)
        .split(/\{\d+\}/)
        .map((p) => p.trim())
        .filter(Boolean)
      if (!parts.every((p) => corpus.includes(p))) unused.push(dict + ': ' + key)
    }
  }
  assert.deepEqual(unused, [], 'Remove these entries or restore the text they translate')
})

test('no English entry is empty or left in Norwegian by mistake', () => {
  for (const dict of dictionaries) {
    for (const [key, value] of Object.entries(json(dict))) {
      assert.equal(typeof value, 'string', dict + ': ' + key)
      assert.ok(value.trim(), dict + ': empty translation for ' + key)
      const holes = (s) =>
        [...s.matchAll(/\{(\d+)\}/g)]
          .map((m) => m[1])
          .sort()
          .join()
      assert.equal(holes(value), holes(key), dict + ': placeholders differ for ' + key)
    }
  }
})

test('every composed key is still a dictionary entry', () => {
  const all = new Set(dictionaries.flatMap((d) => Object.keys(json(d))))
  for (const key of Object.keys(composed)) assert.ok(all.has(key), key + ' is gone: drop it from `composed`')
})
