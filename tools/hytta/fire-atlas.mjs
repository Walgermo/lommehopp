// node tools/hytta/fire-atlas.mjs after tuning the hearth flames.
// Bakes a looping 2D flame into public/hytta/fire.png: 64 frames in an
// 8 × 8 grid, each 64 × 128 texels with the flame base at the bottom.
//   R: square root of normalised heat
//   G: horizontal velocity, 128 + 16 × texels per substep
//   B: vertical velocity, 128 + 16 × texels per substep
// The shader in src/krasj/hytta/fire-tongues.js advects each heat sample
// along these velocities to draw smooth motion between the stored frames.
// Load the PNG as linear data. An sRGB decode would bend the velocities.
import { writeFileSync } from 'node:fs'
import { PNG } from 'pngjs'
import { rng } from '../../src/alpine.js'
import { FIRE_ATLAS } from '../../src/krasj/hytta/fire-atlas.js'

const { width: W, height: H, columns: C, frames: F, substeps: S } = FIRE_ATLAS
const period = F * S
const random = rng(2412)
const TAU = Math.PI * 2

// Every eddy completes a whole number of turns per loop, so the forcing
// repeats exactly. Strong cooling forgets the warm-up within one loop.
const eddies = Array.from({ length: 96 }, () => {
  const k = 0.09 + random() * 0.3
  const a = random() * TAU
  return {
    kx: Math.cos(a) * k,
    ky: Math.sin(a) * k,
    w: (TAU * (1 + Math.floor(random() * 5))) / period,
    phase: random() * TAU,
    amp: (0.8 + random() * 1.2) / (k * 12),
  }
})

const psi = new Float64Array((W + 1) * (H + 1))
const vx = new Float64Array(W * H)
const vy = new Float64Array(W * H)
let heat = new Float64Array(W * H)
let next = new Float64Array(W * H)

function flow(step) {
  for (let y = 0; y <= H; y++)
    for (let x = 0; x <= W; x++) {
      let s = 0
      for (const e of eddies) s += e.amp * Math.sin(e.kx * x + e.ky * y * 0.7 - e.w * step + e.phase)
      psi[y * (W + 1) + x] = s
    }
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * (W + 1) + x
      const u = (psi[i + W + 1] - psi[i] + psi[i + W + 2] - psi[i + 1]) / 2
      const v = -(psi[i + 1] - psi[i] + psi[i + W + 2] - psi[i + W + 1]) / 2
      // Buoyancy accelerates the gas as it rises. Turbulence grows with
      // height so the base stays anchored to the logs.
      const lift = y / H
      vx[y * W + x] = u * (0.25 + 0.95 * lift) - ((x - W / 2) / W) * 0.18 * lift
      vy[y * W + x] = 0.7 + 1.2 * lift + v * (0.15 + 0.4 * lift)
    }
}

function sample(field, x, y) {
  x = Math.min(W - 1, Math.max(0, x))
  y = Math.min(H - 1, Math.max(0, y))
  const x0 = Math.floor(x),
    y0 = Math.floor(y)
  const x1 = Math.min(W - 1, x0 + 1),
    y1 = Math.min(H - 1, y0 + 1)
  const fx = x - x0,
    fy = y - y0
  const a = field[y0 * W + x0] * (1 - fx) + field[y0 * W + x1] * fx
  const b = field[y1 * W + x0] * (1 - fx) + field[y1 * W + x1] * fx
  return a * (1 - fy) + b * fy
}

function step(n) {
  flow(n)
  // A breathing fuel bed: the hot spot wanders slowly along the base.
  const t = (TAU * n) / period
  const centre = W / 2 + 4 * Math.sin(t * 2 + 0.4) + 2 * Math.sin(t * 5 + 1.3)
  const spread = 7.5 + 1.5 * Math.sin(t * 3)
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x
      // Semi-Lagrangian: trace back along the flow and gather the heat.
      let h = sample(heat, x - vx[i], y - vy[i])
      const edge = Math.abs(x - W / 2) / (W / 2)
      // Cooling grows with height and towards the edges, so the column
      // tapers into separate licks instead of filling the cell.
      h = h * (0.972 - 0.03 * edge * edge - 0.012 * (y / H)) - 0.0024
      if (y < 7) {
        const d = (x - centre) / spread
        const flicker = 0.75 + 0.25 * Math.sin(x * 0.9 + t * 7 + y)
        h += 0.12 * Math.exp(-d * d) * flicker * (1 - y / 7)
      }
      next[i] = Math.max(0, h)
    }
  ;[heat, next] = [next, heat]
}

const png = new PNG({ width: W * C, height: H * (F / C) })
const frames = []
for (let n = -2 * period; n < period; n++) {
  step(n)
  if (n >= 0 && n % S === S - 1) frames.push({ heat: heat.slice(), vx: vx.slice(), vy: vy.slice() })
}
// Normalise to the 99.5th percentile so the seething base saturates and
// the licks above keep their range.
const all = Float64Array.from(frames.flatMap((f) => Array.from(f.heat))).sort()
const peak = all[Math.floor(all.length * 0.995)]
const byte = (v) => Math.max(0, Math.min(255, Math.round(v)))
frames.forEach((f, k) => {
  const cx = k % C,
    cy = Math.floor(k / C)
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x
      // Image rows run top-down. UV v=0 is the bottom row of the image.
      const row = (F / C - 1 - cy) * H + (H - 1 - y)
      const o = (row * png.width + cx * W + x) * 4
      png.data[o] = byte(Math.sqrt(Math.min(1, f.heat[i] / peak)) * 255)
      png.data[o + 1] = byte(128 + 16 * f.vx[i])
      png.data[o + 2] = byte(128 + 16 * f.vy[i])
      png.data[o + 3] = 255
    }
})
const out = new URL('../../public/hytta/fire.png', import.meta.url)
writeFileSync(out, PNG.sync.write(png, { colorType: 2 }))
console.log('wrote', out.pathname, png.width + '×' + png.height, 'peak', peak.toFixed(3))
