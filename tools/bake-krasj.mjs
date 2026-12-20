// node tools/bake-krasj.mjs after changing the village footprint or lamps.
// Bake only static projectors and transmission. Movable furniture never
// leaves a shadow in this layer. Three first-order pane deltas per façade
// reconstruct its eight states without a full solver in the render loop.
import { writeFileSync } from 'node:fs'
import { irradiance } from '../src/gi/reciprocal-hrc.js'
import { HOUSES, routeX } from '../src/krasj/layout.js'
import {
  WIDTH,
  HEIGHT,
  PATCH,
  panes,
  xIndex,
  rowIndex,
  dataLength,
} from '../src/krasj/light-field.js'
const n = 128,
  mid = n / 2
const result = new Uint8Array(dataLength)
const clip = (x) => Math.min(1, Math.max(0, x))
function pool(cx, cs, paint, windows = []) {
  const x0 = xIndex(cx) - mid,
    y0 = rowIndex(cs) - mid
  function solve(open) {
    const opacity = new Float64Array(n * n).fill(0.026),
      emission = new Float64Array(n * n)
    function box(x, s, w, d, a, flux = 0) {
      const left = xIndex(x - w / 2) - x0,
        top = rowIndex(s - d / 2) - y0
      const right = Math.max(left + 1, xIndex(x + w / 2) - x0),
        bottom = Math.max(top + 1, rowIndex(s + d / 2) - y0)
      for (let y = top; y < bottom; y++)
        for (let i = left; i < right; i++) {
          const p = y * n + i
          opacity[p] = a
          emission[p] = flux
        }
    }
    const lamp = (x, s, flux, w = 0.98) => box(x, s, w, w, 0.48, flux)
    paint(box, lamp)
    for (const p of windows) {
      if (p !== open) box(p.x, p.s, p.w, 0.2, 0.78)
      for (const side of [-1, 1]) box(p.x + (side * p.w) / 2, p.s, 0.15, 0.42, 0.99)
    }
    const field = irradiance(n, emission, opacity)
    // Convolve the receiver footprint to soften the fine digital paths.
    const out = field.slice()
    for (let y = 1; y < n - 1; y++)
      for (let x = 1; x < n - 1; x++) {
        const i = y * n + x
        const edge = clip(Math.min(x, y, n - 1 - x, n - 1 - y) / 11)
        out[i] = (edge * (field[i] * 4 + field[i - 1] + field[i + 1] + field[i + n] + field[i - n])) / 8
      }
    return out
  }
  const closed = solve(null)
  for (let y = 1; y < n - 1; y++)
    for (let x = 1; x < n - 1; x++) {
      if (x + x0 < 0 || x + x0 >= WIDTH || y + y0 < 0 || y + y0 >= HEIGHT) continue
      const i = (y + y0) * WIDTH + x + x0
      result[i] = Math.min(255, result[i] + Math.round(closed[y * n + x] * 120))
    }
  for (const pane of windows) {
    const open = solve(pane)
    let start = WIDTH * HEIGHT + panes.indexOf(pane) * PATCH * PATCH
    for (let y = -PATCH / 2; y < PATCH / 2; y++)
      for (let x = -PATCH / 2; x < PATCH / 2; x++) {
        const u = xIndex(pane.x) + x - x0,
          v = rowIndex(pane.s) + y - y0
        const i = v * n + u
        const edge = clip((PATCH / 2 - Math.max(Math.abs(x), Math.abs(y))) / 8)
        const delta = u < 1 || v < 1 || u >= n - 1 || v >= n - 1 ? 0 : open[i] - closed[i]
        result[start++] = Math.round(255 * clip((delta * edge * 120) / 255))
      }
  }
}
for (const h of HOUSES) {
  const { x, s, w, d } = h
  pool(
    x,
    s + d / 2,
    (box, lamp) => {
      for (const side of [-1, 1]) {
        for (const depth of [s, s + d]) box(x + (side * w) / 2, depth, 0.48, 0.55, 1)
        for (const k of [0.28, 0.7]) lamp(x + side * 3.25, s + k * d, 2.6)
        for (const k of [0.16, 0.5, 0.84]) lamp(x + (side * w) / 2, s + k * d, 1.25, 0.78)
      }
      lamp(x, s + d * 0.7, 4, 1.36)
      // Threshold lights shine through intact glass at reduced power.
      for (const z of [s + 1.5, s + d - 1.5]) lamp(x, z, 4.2, 1.27)
    },
    panes.filter((p) => p.house === h.kind),
  )
}
const cx = routeX(116, -1)
pool(cx, 116, (box, lamp) => {
  for (const side of [-1, 1]) {
    box(cx + side * 10.55, 116, 2.3, 2.6, 1)
    for (let i = 4; i <= 9; i += 2) lamp(cx + side * i, 114.4, 1.65)
  }
})
for (const [x, s, a] of [
  [6, 170, -0.24],
  [-5, 192, 0.3],
]) {
  pool(x, s, (box, lamp) => {
    for (const sign of [-1, 1]) for (const dx of [-3, 0, 3]) lamp(x + dx, s + sign * 2 + a * dx, 1.35, 0.82)
  })
}
pool(-15, 240, (box, lamp) => {
  box(-21.55, 240, 0.7, 2, 1)
  for (const x of [-20, -17, -14]) lamp(x, 239, 1.7)
})
pool(-10, 350, (box, lamp) => {
  for (let i = -8; i <= 8; i += 2) lamp(-10 + i, 350, 1.25)
})
pool(15, 350, (box, lamp) => {
  lamp(23, 353, 3.8, 2)
  for (const x of [16.4, 20.9, 25.6])
    for (const z of [348, 357.5]) {
      box(x, z, 0.65, 0.65, 1)
      lamp(x, z - 0.6, 1.6, 0.67)
    }
})
// Clamp-to-edge sampling must go dark beyond the surveyed village.
for (let i = 0; i < WIDTH * HEIGHT; i++) {
  const x = i % WIDTH,
    y = Math.floor(i / WIDTH)
  const edge = Math.min(x, WIDTH - 1 - x, y, HEIGHT - 1 - y)
  result[i] = Math.round(result[i] * clip(edge / 9))
}
writeFileSync(new URL('../src/krasj/fjellvik.bin', import.meta.url), result)
