import { labelAreas } from './labels.mjs'
import { modeHelp } from '../src/mode-help.js'
import { formatPoints } from '../src/jump-score.js'
import { mountainName } from '../src/freeride.js'
import { readFileSync } from 'node:fs'
import { crc32, deflate, inflateSync } from 'node:zlib'
import { promisify } from 'node:util'

const compress = promisify(deflate)
const width = 1200,
  height = 630,
  scanline = 1 + width * 3,
  glyphArea = 110 * 205
const templates = {}
const recent = new Map()
const digits = '0123456789:,m'
function displayDistance(cm) {
  return Math.floor(cm / 100) + ',' + String(cm % 100).padStart(2, '0') + ' m'
}
export function displayTime(ms) {
  return (
    Math.floor(ms / 60000) +
    ':' +
    String(Math.floor(ms / 1000) % 60).padStart(2, '0') +
    ',' +
    String(ms % 1000).padStart(3, '0')
  )
}
// Standard PNG, 8-bit RGB. Only the result varies. The template contains a
// rendered game scene followed by offline alpha masks for the result glyphs.
function chunk(code, body) {
  const packet = Buffer.alloc(12 + body.length)
  packet.writeUInt32BE(body.length)
  packet.write(code, 4)
  body.copy(packet, 8)
  packet.writeUInt32BE(crc32(packet.subarray(4, -4)), body.length + 8)
  return packet
}
function loadTemplate(file) {
  return templates[file] ??= inflateSync(readFileSync(new URL(file, import.meta.url)))
}
async function render(ms, jump, free, points, english) {
  const file = points
    ? './points.deflate'
    : free
      ? './fri.deflate'
      : jump
        ? './jump.deflate'
        : './template.deflate'
  const template = loadTemplate(file)
  const raw = Buffer.alloc(height * scanline)
  for (let y = 0; y < height; y++)
    template.copy(raw, y * scanline + 1, y * (scanline - 1), (y + 1) * (scanline - 1))
  let labels, dot = 0
  if (english) {
    const mode = points ? 'points' : free ? 'fri' : jump ? 'jump' : 'race'
    labels = loadTemplate('./' + mode + '-en.deflate')
    for (const area of labelAreas) {
      for (let y = area.y; y < area.y + area.height; y++) {
        labels.copy(raw, y * scanline + 1 + area.x * 3, dot, dot + area.width * 3)
        dot += area.width * 3
      }
    }
  }
  const str = points ? formatPoints(ms) : free ? String(ms) : jump ? displayDistance(ms) : displayTime(ms)
  let cursor = 50
  for (const glyph of str) {
    if (glyph === ' ') {
      cursor += 20
      continue
    }
    const advance = glyph === 'm' ? 103 : ':,'.includes(glyph) ? 33 : 78
    const decimal = glyph === ',' && english
    const mask = decimal ? labels : template
    const offset = decimal ? dot : width * height * 3 + digits.indexOf(glyph) * glyphArea
    const x0 = Math.floor(cursor + (advance - 110) / 2)
    for (let y = 0; y < 205; y++)
      for (let x = 0; x < 110; x++) {
        const a = mask[offset + y * 110 + x]
        if (!a) continue
        const pos = (y + 208) * scanline + 1 + (x0 + x) * 3
        for (let c = 0; c < 3; c++) raw[pos + c] += Math.round(((255 - raw[pos + c]) * a) / 255)
      }
    cursor += advance
  }
  const hdr = Buffer.alloc(13)
  hdr.writeUInt32BE(width)
  hdr.writeUInt32BE(height, 4)
  hdr[8] = 8
  hdr[9] = 2
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', hdr),
    chunk('IDAT', await compress(raw, { level: 3 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}
export function poster(ms, jump = false, free = false, points = false, english = false) {
  const key = (english ? 'en:' : 'nb:') + (points ? 'points:' : free ? 'fri:' : jump ? 'jump:' : 'race:') + ms
  if (!Number.isSafeInteger(ms) || ms <= 0 || ms > (free ? 999999 : jump ? 30000 : 60000))
    throw Error('Ugyldig resultat')
  if (recent.has(key)) return recent.get(key)
  if (recent.size >= 16) recent.delete(recent.keys().next().value)
  const png = render(ms, jump, free, points, english).catch((err) => {
    recent.delete(key)
    throw err
  })
  recent.set(key, png)
  return png
}
const overview =
  'Spill Lommehopp gratis på mobil eller PC. Styr en liten lekehopper gjennom skogen i Fjellside, ta sats i Hoppbakke eller velg din egen linje i Frikjøring.'

function structuredData(origin, canonical, title, description, img) {
  const site = origin + '/#website'
  const game = origin + '/#game'
  const graph = {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'WebSite', '@id': site, url: origin + '/', name: 'Lommehopp', inLanguage: 'nb' },
      {
        '@type': 'WebPage',
        url: canonical,
        name: title,
        description,
        image: img,
        inLanguage: 'nb',
        isPartOf: { '@id': site },
        mainEntity: { '@id': game },
      },
      {
        '@type': 'VideoGame',
        '@id': game,
        name: 'Lommehopp',
        url: origin + '/',
        description: overview,
        image: origin + '/lommehopp.png',
        author: { '@type': 'Person', name: 'Stian Walgermo', url: 'https://www.linkedin.com/in/walgermo/' },
        sameAs: 'https://github.com/Walgermo/lommehopp',
        inLanguage: ['nb', 'en'],
        isAccessibleForFree: true,
        gamePlatform: 'Web browser',
        playMode: ['https://schema.org/SinglePlayer', 'https://schema.org/MultiPlayer'],
        genre: 'Skispill',
      },
    ],
  }
  return (
    '<script type="application/ld+json">' + JSON.stringify(graph).replaceAll('<', '\\u003c') + '</script>'
  )
}

export function metadata(html, origin, ms, jump = false, seed, endless, points = false, review = false, english = false) {
  const href =
    origin +
    (seed
      ? ms
        ? (endless ? '/tur/' : '/fri/') + seed + '/' + ms
        : seed === 'daily'
          ? '/?fri'
          : '/?fri=' + seed
      : jump
        ? ms
          ? (points ? '/hopp/p/' : '/hopp/') + ms
          : '/?hopp'
        : ms
          ? '/duell/' + ms
          : '/')
  const locale = english && ms ? '?lang=en' : ''
  const img = ms ? href + '.png' + locale : origin + (seed ? '/fri.png' : jump ? '/hopp.png' : '/lommehopp.png')
  let title, description
  if (english && ms) {
    const score = points ? formatPoints(ms, '.') : seed ? String(ms) : null
    title = score
      ? 'Can you beat ' + score + ' points at ' + (seed ? mountainName(seed) : 'Hagehoppet') + '?'
      : jump
        ? 'Can you jump further than ' + displayDistance(ms).replace(',', '.') + '?'
        : 'Can you beat my time of ' + displayTime(ms).replace(',', '.') + '?'
    description = 'Play Lommehopp in your browser and take on my ' +
      (seed ? 'freeride' : jump ? 'ski jumping' : 'downhill') + ' challenge.'
  } else if (seed === 'daily') {
    title = 'Frikjøring i puddersnø – dagens fjell | Lommehopp'
    description =
      'Kjør fritt i opptil ti minutter over en norsk fjord. Kombiner svinger og myke landinger, og konkurrer om dagens lengste hopp på samme fjell.'
  } else if (seed) {
    title = ms
      ? 'Slår du ' + ms + ' poeng på ' + mountainName(seed) + '?'
      : 'Frikjøring på ' + mountainName(seed) + ' · Lommehopp'
    description =
      'Fjell ' +
      seed +
      ' i Lommehopp. Kjør din egen linje med tette passeringer, S-svinger og myke landinger.'
  } else if (jump && !ms) {
    title = 'Hoppbakke – skihopping i Hagehoppet | Lommehopp'
    description =
      'Velg mellom 19 startbommer og ta sats med ett trykk. Se hvordan lengde, stilpoeng og vindkompensasjon avgjør hvem som vinner i Hagehoppet.'
  } else if (points) {
    title = 'Slår du ' + formatPoints(ms) + ' poeng i Hagehoppet?'
    description =
      'Treff satsen, finn balansen i svevet og land mykt. Lengde, stil og vind avgjør poengsummen.'
  } else if (jump) {
    title = 'Hopper du lenger enn ' + displayDistance(ms) + ' i Lommehopp?'
    description = 'Jeg hoppet ' + displayDistance(ms) + '. Treff hoppkanten og prøv å slå lengden min!'
  } else {
    title = ms
      ? 'Slår du ' + displayTime(ms) + ' i Lommehopp?'
      : 'Lommehopp – gratis norsk skispill i nettleseren'
    description = ms
      ? 'Jeg kjørte Granskaret på ' + displayTime(ms) + '. Velg startsted og prøv å slå tiden min!'
      : overview
  }
  const canonical = ms ? href : seed ? origin + '/?fri' : href
  const scene = seed
    ? 'Rød skihopper i puddersnø på fjellet'
    : jump
      ? 'Rød skihopper i svev over hoppbakken'
      : 'Rød skihopper i den snødekte granskogen'
  const alt = (locale ? 'Lommehopp' : scene) + ' · ' + title
  const attrs = {
    'og:type': 'website',
    'og:site_name': 'Lommehopp',
    'og:locale': locale ? 'en_GB' : 'nb_NO',
    'og:url': href + locale,
    'og:title': title,
    'og:description': description,
    'og:image': img,
    'og:image:width': '1200',
    'og:image:height': '630',
    'og:image:type': 'image/png',
    'og:image:alt': alt,
    'twitter:card': 'summary_large_image',
    'twitter:image': img,
    'twitter:image:alt': alt,
    'twitter:title': title,
    'twitter:description': description,
  }
  const canonicalTag = '<link rel="canonical" href="' + canonical + '">'
  const policy = review ? 'noindex,nofollow' : ms ? 'noindex,follow' : 'max-image-preview:large'
  const robots = '<meta name="robots" content="' + policy + '">'
  const schema = ms || review ? '' : structuredData(origin, canonical, title, description, img)
  if (jump || seed) {
    html = html.replace(
      /<section id="modeHelp">[\s\S]*?<\/section>/,
      '<section id="modeHelp">' + modeHelp(jump, seed && ms && !endless) + '</section>',
    )
  }
  const tags = Object.entries(attrs)
    .map(
      ([k, v]) =>
        '<meta ' + (k.startsWith('og:') ? 'property' : 'name') + '="' + k + '" content="' + v + '">',
    )
    .join('\n')
  return html
    .replace(/<title>.*?<\/title>/, '<title>' + title + '</title>')
    .replace(
      /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/,
      '<meta name="description" content="' + description + '">',
    )
    .replace('</head>', canonicalTag + robots + '\n' + tags + '\n' + schema + '\n</head>')
    .replace(/<p id="summary">.*?<\/p>/, '<p id="summary">' + description + '</p>')
    .replace(/<body\b/, ms ? '<body data-target="' + ms + '"' : '<body')
}
