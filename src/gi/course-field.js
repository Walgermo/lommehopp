import { DataUtils } from 'three/webgpu'
import { createSolver } from './reciprocal-hrc.js'

const { toHalfFloat, fromHalfFloat } = DataUtils
const flat = () => 0

// Course seeds and lamp positions are known when the course is created.
// Solve a small field only where there are lights. Resample those patches
// into a filterable RG16F pair (incident light, local snow elevation).
export function courseField(sources, blockers = [], elevation = flat) {
  const n = 32
  const clusters = []
  for (const lamp of sources) {
    const [x, s] = lamp
    const group = clusters.find(
      (g) => Math.max(g.x1, x) - Math.min(g.x0, x) <= 20 && Math.max(g.s1, s) - Math.min(g.s0, s) <= 20,
    )
    if (!group) clusters.push({ x0: x, x1: x, s0: s, s1: s, lamps: [lamp] })
    else {
      group.lamps.push(lamp)
      group.x0 = Math.min(group.x0, x)
      group.x1 = Math.max(group.x1, x)
      group.s0 = Math.min(group.s0, s)
      group.s1 = Math.max(group.s1, s)
    }
  }
  const xs = sources.length ? sources.map((l) => l[0]) : [0]
  const ss = sources.length ? sources.map((l) => l[1]) : [0]
  const minX = Math.floor(Math.min(...xs)) - 24
  const minS = Math.floor(Math.min(...ss)) - 24
  const dx = Math.ceil(Math.max(...xs)) - minX + 25
  const ds = Math.ceil(Math.max(...ss)) - minS + 25
  const scale = Math.max(1, dx / 512, ds / 1536)
  const width = Math.ceil(dx / scale),
    height = Math.ceil(ds / scale)
  const pixels = new Uint16Array(2 * width * height)
  const field = { pixels, width, height, scale, minX, minS, clusters: clusters.length, datum: 0 }
  if (!clusters.length) return field
  const solve = createSolver(n)
  const mix = (a, b, t) => a + (b - a) * t
  for (const group of clusters) {
    const cx = (group.x0 + group.x1) / 2,
      cs = (group.s0 + group.s1) / 2
    const step = Math.max(1, (Math.max(group.x1 - group.x0, group.s1 - group.s0) + 22) / (n - 2))
    const e = new Float64Array(n * n),
      a = new Float64Array(n * n).fill(0.064)
    // Sub-cell coverage keeps a narrow post from vanishing and spreads
    // compact bulbs over neighbouring cells with a continuous centroid.
    function rect(x, s, w, d, opacity, power) {
      const l = 16 + (x - w / 2 - cx) / step,
        r = l + w / step
      const t = 16 + (s - d / 2 - cs) / step,
        b = t + d / step
      for (let y = Math.max(1, Math.floor(t)); y < Math.min(b, n - 1); y++)
        for (let i = Math.max(1, Math.floor(l)); i < Math.min(r, n - 1); i++) {
          const weight = (Math.min(i + 1, r) - Math.max(i, l)) * (Math.min(y + 1, b) - Math.max(y, t))
          const p = y * n + i
          a[p] = Math.max(a[p], weight * opacity)
          e[p] += power * weight
        }
    }
    for (const [x, s, w, d, opacity = 1] of blockers) rect(x, s, w, d, opacity, 0)
    for (const [x, s, power = 1, radius = 1.6] of group.lamps) rect(x, s, radius * 2, radius * 2, 0.33, power)
    const incident = solve(e, a)
    const at = (p) => incident[p] + e[p] * 0.2
    const mx = (cx - minX) / scale,
      my = (cs - minS) / scale,
      range = (15 * step) / scale
    for (let y = Math.ceil(my - range); y <= my + range; y++) {
      // Follow the hill along each lamp run, without projecting its light
      // down cliffs or up the sides of the bank beyond the run.
      const floor = elevation(cx, minS + y * scale)
      for (let x = Math.ceil(mx - range); x <= mx + range; x++) {
        const u = ((x - mx) * scale) / step + 15.5,
          v = ((y - my) * scale) / step + 15.5
        const i = Math.floor(u),
          j = Math.floor(v),
          k = j * n + i
        const f = mix(mix(at(k), at(k + 1), u - i), mix(at(k + n), at(k + n + 1), u - i), v - j)
        const edge = Math.min(1, Math.min(u, v, 31 - u, 31 - v) / 4)
        const index = 2 * (y * width + x)
        const prev = fromHalfFloat(pixels[index])
        const power = Math.round(225 * f * edge) / 255
        const total = power + prev
        // Weight overlapping profiles by their share of the light.
        const base = prev ? mix(fromHalfFloat(pixels[index + 1]), floor, power / total) : floor
        pixels[index] = toHalfFloat(Math.min(1, total))
        pixels[index + 1] = toHalfFloat(base)
      }
    }
  }
  return field
}

// Infinite terrain has no fixed boundaries or buildings. Reuse one solved
// footprint for exposed ice, placing it in absolute 64 m cells. Leave the
// outermost texel dark for clamp-to-edge sampling. A replay cut costs the
// same as crossing one cell and never asks the physics cache for terrain.
export function iceWindow(ice, elevation = flat) {
  const { pixels: stamp, width, minX, minS } = courseField([[0, 0, 0.82, 3.5]])
  const size = 320
  const pixels = new Uint16Array(2 * size * size)
  const field = { pixels, width: size, height: size, scale: 1, move }
  function move(x, s) {
    const left = Math.round(x / 64) * 64 - 160
    const top = Math.round(s / 64) * 64 - 160
    if (field.minX === left && field.minS === top) return false
    field.minX = left
    field.minS = top
    // Keep half-float precision even many kilometres into a descent.
    field.datum = Math.round(elevation(left + 160, top + 160))
    pixels.fill(0)
    for (let y = 32; y < size; y += 64)
      for (let i = 32; i < size; i += 64) {
        const cx = left + i,
          cs = top + y
        if (cs < 0) continue
        let power = 0.35,
          offset
        for (let v = -16; v <= 16; v += 4)
          for (let u = -16; u <= 16; u += 4) {
            const sample = ice(cx + u, cs + v)
            if (sample > power) {
              offset = (y + v) * size + i + u
              power = sample
            }
          }
        if (cx === 0 && cs === 0) {
          offset = (y + 2) * size + i - 10
          power = 0.8
        }
        if (offset === undefined) continue
        const px = left + (offset % size)
        const ps = top + Math.floor(offset / size)
        for (let v = -15; v <= 15; v++) {
          const floor = toHalfFloat(elevation(px, ps + v) - field.datum)
          for (let u = -15; u <= 15; u++) {
            const index = 2 * (offset + v * size + u)
            pixels[index] = toHalfFloat(power * fromHalfFloat(stamp[2 * ((v - minS) * width + u - minX)]))
            pixels[index + 1] = floor
          }
        }
      }
    return true
  }
  move(0, 0)
  return field
}
