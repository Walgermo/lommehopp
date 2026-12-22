// node tools/bake-snow.mjs [preview.png]
// Bakes public/caldera/snow.webp: a tileable patch of settled snow, 3.8 course
// units across. The jumper is a 15 cm toy and a unit is 8 cm, so this is a
// 30 cm macro shot: single grains of 1-2 mm and clumps up to 1.5 cm. The surface is built the way a real
// one is: a wind-worked base, clumps that landed on it, then thousands of
// rounded grains, sintered together by a light diffusion.
// R, G = surface slope along u and v (0.5 = level, SLOPE_RANGE per unit),
// B = openness of the cavities, A = height.
import { writeFileSync } from 'node:fs'
import sharp from 'sharp'
import { SNOW_SLOPE_RANGE, SNOW_TILE } from '../src/gpu/snow-tile.js'

const N = 1024
let state = 90217
const rand = () => {
  state = (state + 0x6d2b79f5) | 0
  let t = Math.imul(state ^ (state >>> 15), 1 | state)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const wrap = (i) => ((i % N) + N) % N

// Periodic gradient noise with random gradients. Amplitudes are in texels.
function octave(out, cellsX, cellsY, amplitude) {
  const angles = Float32Array.from({ length: cellsX * cellsY }, () => rand() * Math.PI * 2)
  const dot = (i, j, x, y) => {
    const a = angles[(j % cellsY) * cellsX + (i % cellsX)]
    return Math.cos(a) * x + Math.sin(a) * y
  }
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10)
  for (let r = 0; r < N; r++)
    for (let c = 0; c < N; c++) {
      const x = (c / N) * cellsX,
        y = (r / N) * cellsY
      const i = Math.floor(x),
        j = Math.floor(y),
        a = x - i,
        b = y - j,
        u = fade(a),
        v = fade(b)
      const top = dot(i, j, a, b) * (1 - u) + dot(i + 1, j, a - 1, b) * u
      const low = dot(i, j + 1, a, b - 1) * (1 - u) + dot(i + 1, j + 1, a - 1, b - 1) * u
      out[r * N + c] += amplitude * (top * (1 - v) + low * v)
    }
}

// Binomial blur on the torus, repeated for a wider kernel.
function blur(src, passes) {
  let a = Float32Array.from(src),
    b = new Float32Array(src.length)
  for (let k = 0; k < passes; k++) {
    for (let r = 0; r < N; r++)
      for (let c = 0; c < N; c++)
        b[r * N + c] = 0.25 * (a[r * N + wrap(c - 1)] + a[r * N + wrap(c + 1)]) + 0.5 * a[r * N + c]
    for (let r = 0; r < N; r++)
      for (let c = 0; c < N; c++)
        a[r * N + c] = 0.25 * (b[wrap(r - 1) * N + c] + b[wrap(r + 1) * N + c]) + 0.5 * b[r * N + c]
  }
  return a
}

// Settle one flattened grain on the highest snow under its centre.
function grain(h, radius, squash, bury) {
  const cx = rand() * N,
    cy = rand() * N,
    stretch = 0.72 + rand() * 0.56,
    turn = rand() * Math.PI
  const cos = Math.cos(turn),
    sin = Math.sin(turn)
  const seat = h[wrap(Math.floor(cy)) * N + wrap(Math.floor(cx))] - bury * radius * squash
  const reach = Math.ceil(radius * 1.4)
  for (let j = -reach; j <= reach; j++)
    for (let i = -reach; i <= reach; i++) {
      const x = Math.floor(cx) + i,
        y = Math.floor(cy) + j
      const dx = x + 0.5 - cx,
        dy = y + 0.5 - cy
      const p = (dx * cos + dy * sin) / stretch,
        q = (dy * cos - dx * sin) * stretch
      const d = (p * p + q * q) / (radius * radius)
      if (d >= 1) continue
      const at = wrap(y) * N + wrap(x)
      h[at] = Math.max(h[at], seat + radius * squash * Math.sqrt(1 - d))
    }
}

let h = new Float32Array(N * N)
octave(h, 4, 5, 11)
octave(h, 7, 11, 7)
octave(h, 17, 23, 3.6)
octave(h, 41, 47, 2)
// Clumps first, so that the finer grains collect over and between them.
for (let k = 0; k < 420; k++) grain(h, 9 + 15 * rand() ** 3, 0.34, 0.62)
h = blur(h, 5)
for (let k = 0; k < 9000; k++) grain(h, 3.4 + 4.2 * rand() ** 2, 0.42, 0.5)
h = blur(h, 1)
for (let k = 0; k < 90000; k++) grain(h, 1.6 + 1.5 * rand(), 0.5, 0.55)
h = blur(h, 1)

const near = blur(h, 14),
  wide = blur(near, 90)
let spread = 0
for (let i = 0; i < N * N; i++) spread += (h[i] - wide[i]) ** 2
const contrast = (0.2 * 255) / Math.sqrt(spread / (N * N))
const bytes = new Uint8ClampedArray(N * N * 4)
let slopeSum = 0
for (let r = 0; r < N; r++)
  for (let c = 0; c < N; c++) {
    const i = r * N + c
    const du = (h[r * N + wrap(c + 1)] - h[r * N + wrap(c - 1)]) / 2
    // The loader flips the image, so v runs against the rows.
    const dv = (h[wrap(r - 1) * N + c] - h[wrap(r + 1) * N + c]) / 2
    slopeSum += du * du + dv * dv
    bytes[i * 4] = 127.5 + (du / SNOW_SLOPE_RANGE) * 255
    bytes[i * 4 + 1] = 127.5 + (dv / SNOW_SLOPE_RANGE) * 255
    bytes[i * 4 + 2] =
      255 * Math.min(1, Math.max(0, 0.82 + 0.16 * (h[i] - near[i]) + 0.035 * (near[i] - wide[i])))
    bytes[i * 4 + 3] = 127.5 + contrast * (h[i] - wide[i])
  }
console.log('rms slope', Math.sqrt(slopeSum / (N * N)).toFixed(3), 'tile', SNOW_TILE)
const image = sharp(Buffer.from(bytes.buffer), { raw: { width: N, height: N, channels: 4 } })
await image
  .clone()
  .webp({ quality: 78, alphaQuality: 60, exact: true, smartSubsample: true, effort: 6 })
  .toFile('public/caldera/snow.webp')
if (process.argv[2]) {
  const light = new Uint8ClampedArray(N * N)
  for (let i = 0; i < N * N; i++) {
    const x = (bytes[i * 4] / 255 - 0.5) * SNOW_SLOPE_RANGE,
      y = (bytes[i * 4 + 1] / 255 - 0.5) * SNOW_SLOPE_RANGE
    light[i] = (255 * Math.max(0, 0.55 - 0.6 * x + 0.35 * y)) / Math.hypot(x, y, 1)
  }
  writeFileSync(
    process.argv[2],
    await sharp(Buffer.from(light.buffer), { raw: { width: N, height: N, channels: 1 } })
      .png()
      .toBuffer(),
  )
}
