// Offline material data. Requires libwebp's dwebp and cwebp.
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { PNG } from 'pngjs'
const maxBuffer = 64 * 1024 * 1024
function read(name) {
  return PNG.sync.read(
    execFileSync('dwebp', ['-quiet', 'public/' + name + '.webp', '-o', '-'], { maxBuffer }),
  )
}
function save(name, png) {
  writeFileSync(
    'public/' + name + '.webp',
    execFileSync('cwebp', ['-quiet', '-lossless', '-exact', '-o', '-', '--', '-'], {
      input: PNG.sync.write(png),
      maxBuffer,
    }),
  )
}
function engrave() {
  const tile = read('caldera/walnut')
  const { width: w, height: h, data } = tile
  const clamp = (x) => Math.max(0, Math.min(1, x))
  const cut = new Float32Array(w * h)
  const byte = (x) => Math.round(clamp(x / 255) * 255)
  // Interrupted paint transfer with a raised leading edge and three parallel gouges.
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x,
        u = x / w,
        v = y / h
      const grain = data[4 * i + 3] / 255 - 0.5
      for (const [a, b, angle, size, radius, paint] of [
        [0.31, 0.24, 0.19, 0.19, 0.013, 1],
        [0.68, 0.74, -0.61, 0.114, 0.006, 0],
        [0.69, 0.747, -0.6, 0.103, 0.003, 0],
        [0.72, 0.738, -0.58, 0.08, 0.003, 0],
        [0.22, 0.63, -0.1, 0.09, 0.008, 0],
        [0.78, 0.28, 1.2, 0.11, 0.011, 1],
      ]) {
        const along = (u - a) * Math.cos(angle) + (v - b) * Math.sin(angle)
        if (Math.abs(along) > size) continue
        const across = (v - b) * Math.cos(angle) - (u - a) * Math.sin(angle)
        const d = Math.abs(across / radius + grain * 2) + Math.pow(along / size, 4)
        const mask = clamp((1 - d) * 3 + grain * 3)
        cut[i] += mask * (paint ? 0.55 : -1) + 0.32 * clamp(1 - 4 * Math.abs(d - 1))
        data[4 * i + 2] = byte(data[4 * i + 2] + (paint ? -55 : 38) * mask)
        data[4 * i + 3] = byte(data[4 * i + 3] + (paint ? 39 : -48) * mask)
      }
    }
  for (let i = w; i < w * (h - 1); i++) {
    const x = data[4 * i] - 128 + (cut[i - 1] - cut[i + 1]) * 48
    const y = data[4 * i + 1] - 128 + (cut[i + w] - cut[i - w]) * 48
    const scale = 126 / Math.max(126, Math.hypot(x, y))
    data[4 * i] = byte(128 + x * scale)
    data[4 * i + 1] = byte(128 + y * scale)
  }
  save('caldera/scuffed', tile)
}
engrave()

// Integrate measured tangent slopes on a periodic domain. Solve the Poisson
// equation coarse to fine to retain broad depressions as well as tool marks.
// Pack depth in red beside existing linear roughness in green.
function relief(name) {
  const path = 'hytta/textures/' + name
  const scan = read(path + '_nor_gl'),
    target = read(path + '_rough')
  const w = target.width
  if (target.height !== w || scan.width !== w * 2 || scan.height !== w * 2)
    throw Error('Unexpected scan size')
  const gx = new Float32Array(w * w),
    gy = new Float32Array(w * w)
  for (let i = 0; i < w * w; i++)
    for (const d of [0, 1, w * 2, w * 2 + 1]) {
      const k = 4 * (Math.floor(i / w) * w * 4 + 2 * (i % w) + d)
      const z = Math.max(45, scan.data[k + 2] - 127.5)
      gx[i] -= (scan.data[k] - 127.5) / (4 * z)
      gy[i] += (scan.data[k + 1] - 127.5) / (4 * z)
    }
  let field
  for (let n = 8; n <= w; n *= 2) {
    const r = w / n,
      x = new Float32Array(n * n),
      y = x.slice(),
      rhs = x.slice()
    let a = x.slice(),
      b = x.slice()
    const at = (i, j) => ((i + n) % n) + n * ((j + n) % n)
    for (let j = 0; j < w; j++)
      for (let i = 0; i < w; i++) {
        const k = at(Math.floor(i / r), Math.floor(j / r))
        x[k] += gx[i + j * w] / r
        y[k] += gy[i + j * w] / r
      }
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const k = at(i, j)
        rhs[k] = (x[at(i + 1, j)] - x[at(i - 1, j)] + y[at(i, j + 1)] - y[at(i, j - 1)]) * 0.5
        if (field) a[k] = field[(i >> 1) + (j >> 1) * (n / 2)]
      }
    for (let p = 0; p < 48; p++) {
      for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
          const k = at(i, j)
          b[k] = (a[at(i - 1, j)] + a[at(i + 1, j)] + a[at(i, j - 1)] + a[at(i, j + 1)] - rhs[k]) * 0.25
        }
      ;[a, b] = [b, a]
    }
    field = a
  }
  const sorted = field.slice().sort(),
    lo = sorted[Math.floor(w * w * 0.015)],
    hi = sorted[Math.floor(w * w * 0.985)]
  for (let i = 0; i < w * w; i++) {
    target.data[4 * i] = Math.round(255 * Math.max(0, Math.min(1, (hi - field[i]) / (hi - lo))))
    target.data[4 * i + 2] = 0
  }
  save(path + '_relief', target)
}
for (const name of ['stone', 'floor']) relief(name)
