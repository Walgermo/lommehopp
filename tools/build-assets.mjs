#!/usr/bin/env node
// Asset build: compress what the Blender scripts, texture packers and music
// exports put in public/. Outputs are committed, like every other baked asset.
//
//   npm run assets               # models + music + textures (where the encoder exists)
//   npm run assets -- models     # one step: models | music | textures | transcoder
//   npm run assets -- --check    # exit 1 if anything is still uncompressed
//
// Models: glTF-Transform + meshoptimizer, EXT_meshopt_compression (as
// gltfpack does it). Vertex order is optimised for the post-transform cache
// and fetch (`reorder`), normals and colours are quantised (KHR_mesh_quantization),
// and every buffer goes through meshopt's vertex/index codecs, which also make
// the file compress better over HTTP. Positions stay float32 and in mesh space:
// several modes read kit geometry on the CPU and tests hold sub-micron fits.
// Hytta's decorative kits round position mantissas like meshopt's exponential
// filter (gltfpack -vpf) for a further cut. A file that already uses
// EXT_meshopt_compression is skipped, so re-running never compounds loss.
// Re-export from Blender, then run this again.
//
// Music: Opus in WebM next to each MP3 (the MP3 stays as the fallback for
// browsers without Opus). The encoder's pre-skip and end trimming keep the
// timeline sample-aligned; --verify checks duration and alignment every 5 s,
// which covers every entry point in src/music.js and src/park/music.js.
//
// Textures: KTX2 / Basis Universal with KTX-Software's `toktx` (ETC1S for
// colour, UASTC + Zstandard for normal and data maps), written next to the
// source image and listed in src/core/asset-variants.json, which the asset
// manager (src/core/assets.js) consults. Skipped with a note when `toktx` is
// not installed.

import { execFileSync, spawnSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { join, relative } from 'node:path'

const root = new URL('..', import.meta.url).pathname
const pub = join(root, 'public')
const variantsFile = join(root, 'src/core/asset-variants.json')
const args = process.argv.slice(2)
const check = args.includes('--check')
const verify = args.includes('--verify')
const steps = args.filter((a) => !a.startsWith('--'))
const run = (step) => !steps.length || steps.includes(step)

/** Per asset class settings. */
export const MODEL_CLASSES = [
  // Decorative Hytta kits: geometry is only drawn and fitted to bounding boxes.
  { match: /^hytta\//, positionBits: 16 },
  // Riders, lantern, gondola, Krasj and Fjordrush kits: positions lossless.
  { match: /.*/, positionBits: 0 },
]
export const NORMAL_BITS = 10
export const COLOR_BITS = 12
export const MUSIC = { dir: 'music', bitrate: '96k', minSourceRate: 160000 }
// toktx settings per texture role (file name suffix).
export const TEXTURE_CLASSES = [
  {
    match: /_(nor_gl|normal)\.\w+$/,
    args: [
      '--encode',
      'uastc',
      '--uastc_quality',
      '2',
      '--zcmp',
      '19',
      '--assign_oetf',
      'linear',
      '--normal_mode',
    ],
  },
  {
    match: /_(rough|ao|orm)\.\w+$/,
    args: ['--encode', 'uastc', '--uastc_quality', '2', '--zcmp', '19', '--assign_oetf', 'linear'],
  },
  {
    match: /_diff\.\w+$|\/vista\.\w+$/,
    args: ['--encode', 'etc1s', '--clevel', '4', '--qlevel', '255', '--assign_oetf', 'srgb'],
  },
]

function walk(dir, ext) {
  const out = []
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) out.push(...walk(path, ext))
    else if (path.endsWith(ext)) out.push(path)
  }
  return out.sort()
}
const kb = (n) => (n / 1024).toFixed(0) + ' KB'
const variants = existsSync(variantsFile) ? JSON.parse(readFileSync(variantsFile, 'utf8')) : {}
let pending = 0

function glbJSON(bytes) {
  return JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString('utf8'))
}

// Round float32 mantissas the way meshopt's exponential filter does (shared
// exponent per vertex, `bits` of mantissa), keeping float32 positions.
export function roundPositions(array, bits) {
  const out = new Float32Array(array.length)
  for (let i = 0; i < array.length; i += 3) {
    const m = Math.max(Math.abs(array[i]), Math.abs(array[i + 1]), Math.abs(array[i + 2]))
    if (!m) continue
    const exp = Math.ceil(Math.log2(m)) - (bits - 1)
    const scale = 2 ** exp
    for (let c = 0; c < 3; c++) out[i + c] = Math.round(array[i + c] / scale) * scale
  }
  return out
}

async function models() {
  const { NodeIO } = await import('@gltf-transform/core')
  const { ALL_EXTENSIONS, EXTMeshoptCompression } = await import('@gltf-transform/extensions')
  const { quantize, reorder } = await import('@gltf-transform/functions')
  const { MeshoptEncoder, MeshoptDecoder } = await import('meshoptimizer')
  await MeshoptEncoder.ready
  await MeshoptDecoder.ready
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder })
  let before = 0,
    after = 0
  for (const file of walk(pub, '.glb')) {
    const name = relative(pub, file)
    const raw = readFileSync(file)
    if (glbJSON(raw).extensionsUsed?.includes('EXT_meshopt_compression')) continue
    pending++
    if (check) {
      console.log('uncompressed model', name)
      continue
    }
    const { positionBits } = MODEL_CLASSES.find((c) => c.match.test(name))
    const doc = await io.readBinary(raw)
    const transforms = [reorder({ encoder: MeshoptEncoder, target: 'size' })]
    if (positionBits)
      transforms.push((document) => {
        for (const mesh of document.getRoot().listMeshes())
          for (const prim of mesh.listPrimitives()) {
            const position = prim.getAttribute('POSITION')
            if (position?.getComponentType() === 5126)
              position.setArray(roundPositions(position.getArray(), positionBits))
          }
      })
    transforms.push(
      quantize({
        pattern: /^(NORMAL|TANGENT|COLOR_\d+)$/,
        quantizeNormal: NORMAL_BITS,
        quantizeColor: COLOR_BITS,
      }),
    )
    await doc.transform(...transforms)
    doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: 'quantize' })
    const out = Buffer.from(await io.writeBinary(doc))
    writeFileSync(file, out)
    before += raw.length
    after += out.length
    console.log(name.padEnd(28), kb(raw.length).padStart(8), '->', kb(out.length).padStart(8))
  }
  if (before) console.log('models'.padEnd(28), kb(before).padStart(8), '->', kb(after).padStart(8))
}

const ffmpeg = () => spawnSync('ffmpeg', ['-version']).status === 0

// Decode to mono float PCM at 48 kHz for alignment checks.
function pcm(file) {
  const out = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', file, '-ac', '1', '-ar', '48000', '-f', 'f32le', '-'],
    {
      maxBuffer: 1 << 30,
    },
  )
  return new Float32Array(out.buffer, out.byteOffset, out.length / 4)
}

/** Lag (in samples) that best aligns `b` to `a` around `at`, by normalized cross-correlation. */
export function bestLag(a, b, at, window = 4800, range = 480) {
  let best = 0,
    score = -Infinity
  for (let lag = -range; lag <= range; lag++) {
    let dot = 0,
      na = 0,
      nb = 0
    for (let i = 0; i < window; i++) {
      const x = a[at + i] ?? 0,
        y = b[at + i + lag] ?? 0
      dot += x * y
      na += x * x
      nb += y * y
    }
    const s = na && nb ? dot / Math.sqrt(na * nb) : -1
    if (s > score) ((score = s), (best = lag))
  }
  return { lag: best, score }
}

function music() {
  if (!ffmpeg()) {
    console.log('music: ffmpeg not found, skipped')
    return
  }
  const report = []
  for (const file of walk(join(pub, MUSIC.dir), '.mp3')) {
    const opus = file.replace(/\.mp3$/, '.webm')
    const url = '/' + relative(pub, file)
    // Sources at 128 kbps or less gain too little to carry a second file.
    const rate = Number(
      execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=bit_rate', '-of', 'csv=p=0', file]),
    )
    if (rate <= MUSIC.minSourceRate) continue
    if (!existsSync(opus) || statSync(opus).mtimeMs < statSync(file).mtimeMs) {
      pending++
      if (check) {
        console.log('missing Opus variant', url)
        continue
      }
      // 48 kHz is Opus' native rate; VBR at the target bitrate, music tuning.
      execFileSync('ffmpeg', [
        '-v',
        'error',
        '-y',
        '-i',
        file,
        '-map_metadata',
        '-1',
        '-vn',
        '-c:a',
        'libopus',
        '-b:a',
        MUSIC.bitrate,
        '-vbr',
        'on',
        '-application',
        'audio',
        '-compression_level',
        '10',
        opus,
      ])
      console.log(
        relative(pub, file).padEnd(36),
        kb(statSync(file).size).padStart(8),
        '->',
        kb(statSync(opus).size).padStart(8),
      )
    }
    variants[url] = { ...variants[url], opus: '/' + relative(pub, opus) }
    if (verify) {
      const a = pcm(file),
        b = pcm(opus)
      let worst = 0,
        weakest = 1
      for (let t = 1; (t + 1) * 48000 < a.length; t += 5) {
        const { lag, score } = bestLag(a, b, t * 48000)
        if (score < 0.5) continue // silence or a transient-free window
        worst = Math.max(worst, Math.abs(lag))
        weakest = Math.min(weakest, score)
      }
      const row = {
        file: url,
        mp3Seconds: +(a.length / 48000).toFixed(4),
        opusSeconds: +(b.length / 48000).toFixed(4),
        maxOffsetMs: +((worst / 48000) * 1000).toFixed(3),
        minCorrelation: +weakest.toFixed(4),
      }
      report.push(row)
      console.log(row)
    }
  }
  if (verify) writeFileSync(join(root, 'docs/music-alignment.json'), JSON.stringify(report, null, 2) + '\n')
}

function textures() {
  if (spawnSync('toktx', ['--version']).status !== 0) {
    console.log('textures: toktx (KTX-Software) not installed, KTX2 step skipped')
    return
  }
  for (const file of [...walk(join(pub, 'hytta'), '.webp'), ...walk(join(pub, 'hytta'), '.png')]) {
    const cls = TEXTURE_CLASSES.find((c) => c.match.test(file))
    if (!cls) continue
    const out = file.replace(/\.\w+$/, '.ktx2')
    const url = '/' + relative(pub, file)
    if (!existsSync(out) || statSync(out).mtimeMs < statSync(file).mtimeMs) {
      pending++
      if (check) continue
      execFileSync('toktx', ['--t2', '--genmipmap', ...cls.args, out, file])
      console.log(
        relative(pub, file).padEnd(36),
        kb(statSync(file).size).padStart(8),
        '->',
        kb(statSync(out).size).padStart(8),
      )
    }
    variants[url] = { ...variants[url], ktx2: '/' + relative(pub, out) }
  }
}

// three's Basis Universal transcoder, served for KTX2Loader at /basis/.
function transcoder() {
  const from = join(root, 'node_modules/three/examples/jsm/libs/basis')
  mkdirSync(join(pub, 'basis'), { recursive: true })
  for (const name of ['basis_transcoder.js', 'basis_transcoder.wasm']) {
    const target = join(pub, 'basis', name)
    if (existsSync(target) && readFileSync(target).equals(readFileSync(join(from, name)))) continue
    pending++
    if (!check) copyFileSync(join(from, name), target)
  }
}

if (import.meta.url === 'file://' + process.argv[1]) {
  if (run('models')) await models()
  if (run('music')) music()
  if (run('textures')) textures()
  if (run('transcoder')) transcoder()
  if (!check) {
    const sorted = Object.fromEntries(
      Object.keys(variants)
        .sort()
        .map((k) => [k, variants[k]]),
    )
    writeFileSync(variantsFile, JSON.stringify(sorted, null, 2) + '\n')
  }
  if (check && pending) {
    console.log(pending + ' asset(s) need `npm run assets`')
    process.exit(1)
  }
}
