// node tools/pack-caldera.mjs /path/to/unpacked/Caldera-Materials/materials
// Caldera v1.0.0, see THIRD_PARTY.md. Requires cwebp (libwebp).
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PNG } from 'pngjs'

const output = 'public/caldera'
mkdirSync(output, { recursive: true })
// Keep the large features legible. Tiny hardware doesn't warrant a 2K map.
const sizes = {
  '05-plaster': 256,
  '06-cedar': 256,
  '07-brass': 128,
  '08-celadon': 256,
  '10-walnut': 512,
  '12-linen': 256,
  '14-basalt': 256,
  '15-wetrock': 256,
  '19-cast': 256,
  '22-pebbles': 256,
  '23-steel': 128,
}
const linear = Float32Array.from({ length: 256 }, (_, i) =>
  i <= 10 ? i / 3294.6 : ((i / 255 + 0.055) / 1.055) ** 2.4,
)

for (const [folder, width] of Object.entries(sizes)) {
  const read = (name) => {
    const image = PNG.sync.read(readFileSync(join(process.argv[2], folder, name + '.png')))
    if (image.width !== 2048 || image.height !== 2048) throw Error('Unexpected map size')
    return image.data
  }
  const color = read('BaseColor')
  const ao = read('AO')
  const normal = read('Normal')
  const roughness = read('Roughness')
  const step = 2048 / width
  const tile = new Float32Array(width * width * 4)
  let sum = 0
  // Area filter before packing. Preserve +Y and let distant normal slopes
  // average back to flat. Keep lighting out of the game's painted colours.
  for (let y = 0; y < 2048; y++) {
    for (let x = 0; x < 2048; x++) {
      const src = (y * 2048 + x) * 4
      const dst = (Math.floor(y / step) * width + Math.floor(x / step)) * 4
      const luma =
        0.2126 * linear[color[src]] + 0.7152 * linear[color[src + 1]] + 0.0722 * linear[color[src + 2]]
      const signal = Math.log(0.005 + luma) + 0.8 * (ao[src] / 255 - 1)
      tile[dst] += normal[src]
      tile[dst + 1] += normal[src + 1]
      tile[dst + 2] += roughness[src]
      tile[dst + 3] += signal
      sum += signal
    }
  }
  const mean = sum / 2048 ** 2
  const bytes = new Uint8ClampedArray(tile.length)
  for (let i = 0; i < tile.length; i += 4) {
    for (let j = 0; j < 3; j++) bytes[i + j] = tile[i + j] / step ** 2
    bytes[i + 3] = 128 + 106 * Math.tanh(tile[i + 3] / step ** 2 - mean)
  }
  const png = PNG.sync.write({ data: bytes, width, height: width })
  // Lossless RGB is essential. Chroma subsampling would mix XY and roughness.
  const data = execFileSync('cwebp', ['-quiet', '-lossless', '-z', '9', '-o', '-', '--', '-'], { input: png })
  const tag = folder.split('-')[1]
  writeFileSync(join(output, tag + '.webp'), data)
  console.log(tag, data.length)
}
