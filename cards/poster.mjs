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
async function render(ms, jump, free, points) {
  const file = points
    ? './points.deflate'
    : free
      ? './fri.deflate'
      : jump
        ? './jump.deflate'
        : './template.deflate'
  const template = (templates[file] ??= inflateSync(readFileSync(new URL(file, import.meta.url))))
  const raw = Buffer.alloc(height * scanline)
  for (let y = 0; y < height; y++)
    template.copy(raw, y * scanline + 1, y * (scanline - 1), (y + 1) * (scanline - 1))
  const str = points ? formatPoints(ms) : free ? String(ms) : jump ? displayDistance(ms) : displayTime(ms)
  let cursor = 50
  for (const glyph of str) {
    if (glyph === ' ') {
      cursor += 20
      continue
    }
    const advance = glyph === 'm' ? 103 : ':,'.includes(glyph) ? 33 : 78
    const offset = width * height * 3 + digits.indexOf(glyph) * glyphArea
    const x0 = Math.floor(cursor + (advance - 110) / 2)
    for (let y = 0; y < 205; y++)
      for (let x = 0; x < 110; x++) {
        const a = template[offset + y * 110 + x]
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
export function poster(ms, jump = false, free = false, points = false) {
  const key = points ? 'points:' + ms : free ? 'fri:' + ms : jump ? 'jump:' + ms : 'race:' + ms
  if (!Number.isSafeInteger(ms) || ms <= 0 || ms > (free ? 999999 : jump ? 30000 : 60000))
    throw Error('Ugyldig resultat')
  if (recent.has(key)) return recent.get(key)
  if (recent.size >= 16) recent.delete(recent.keys().next().value)
  const png = render(ms, jump, free, points).catch((err) => {
    recent.delete(key)
    throw err
  })
  recent.set(key, png)
  return png
}
export function metadata(html, origin, ms, jump = false, seed, endless, points = false, review = false) {
  const href =
    origin +
    (seed
      ? ms
        ? (endless ? '/tur/' : '/fri/') + seed + '/' + ms
        : '/?fri=' + seed
      : jump
        ? ms
          ? (points ? '/hopp/p/' : '/hopp/') + ms
          : '/?hopp'
        : ms
          ? '/duell/' + ms
          : '/')
  const img = ms ? href + '.png' : origin + (seed ? '/fri.png' : jump ? '/hopp.png' : '/lommehopp.png')
  let title, description
  if (seed) {
    title = ms
      ? 'Slår du ' + ms + ' poeng på ' + mountainName(seed) + '?'
      : 'Frikjøring på ' + mountainName(seed) + ' · Lommehopp'
    description =
      'Fjell ' +
      seed +
      ' i Lommehopp. Kjør din egen linje med tette passeringer, S-svinger og myke landinger.'
  } else if (points) {
    title = ms ? 'Slår du ' + formatPoints(ms) + ' poeng i Hagehoppet?' : 'Lommehopp – Hagehoppet'
    description =
      'Treff satsen, finn balansen i svevet og land mykt. Lengde, stil og vind avgjør poengsummen.'
  } else if (jump) {
    title = ms
      ? 'Hopper du lenger enn ' + displayDistance(ms) + ' i Lommehopp?'
      : 'Lommehopp – Hvor langt hopper du?'
    description = ms
      ? 'Jeg hoppet ' + displayDistance(ms) + '. Treff hoppkanten og prøv å slå lengden min!'
      : 'Velg startsted, sats på hoppkanten og juster vinkelen i lufta. Hvor langt klarer du å hoppe i Lommehopp?'
  } else {
    title = ms ? 'Slår du ' + displayTime(ms) + ' i Lommehopp?' : 'Lommehopp – Finn raskeste vei ned!'
    description = ms
      ? 'Jeg kjørte Granskaret på ' + displayTime(ms) + '. Velg startsted og prøv å slå tiden min!'
      : 'Slipp en skihopper ned Granskaret. Finn din egen linje gjennom 33,6 meter med snø, is og skog.'
  }
  const canonical = ms ? href : seed ? origin + '/?fri' : href
  const scene = seed
    ? 'Rød skihopper i puddersnø på fjellet'
    : jump
      ? 'Rød skihopper i svev over hoppbakken'
      : 'Rød skihopper i den snødekte granskogen'
  const alt = scene + ' · ' + title
  const attrs = {
    'og:type': 'website',
    'og:site_name': 'Lommehopp',
    'og:locale': 'nb_NO',
    'og:url': href,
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
  const robots = review ? '<meta name="robots" content="noindex,nofollow">' : ''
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
    .replace('</head>', canonicalTag + robots + '\n' + tags + '\n</head>')
    .replace(/<body\b/, ms ? '<body data-target="' + ms + '"' : '<body')
}
