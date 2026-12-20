import { createSolver } from './reciprocal-hrc.js'

// Course seeds and lamp positions are known when the course is created.
// Solve a small field only where there are lights. Resample those patches
// into one texture, so the cost per fragment is independent of lamp count.
export function courseField(sources, blockers = []) {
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
  const pixels = new Uint8Array(width * height)
  if (!clusters.length) return { pixels, width, height, scale, minX, minS, clusters: 0 }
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
    for (let y = Math.ceil(my - range); y <= my + range; y++)
      for (let x = Math.ceil(mx - range); x <= mx + range; x++) {
        const u = ((x - mx) * scale) / step + 15.5,
          v = ((y - my) * scale) / step + 15.5
        const i = Math.floor(u),
          j = Math.floor(v),
          k = j * n + i
        const f = mix(mix(at(k), at(k + 1), u - i), mix(at(k + n), at(k + n + 1), u - i), v - j)
        const edge = Math.min(1, Math.min(u, v, 31 - u, 31 - v) / 4)
        const index = y * width + x
        pixels[index] = Math.min(255, pixels[index] + Math.round(225 * f * edge))
      }
  }
  return { pixels, width, height, scale, minX, minS, clusters: clusters.length }
}

// Infinite terrain has no fixed boundaries or buildings. Reuse one solved
// footprint for exposed ice, placing it in absolute 64 m cells. Leave the
// outermost texel dark for clamp-to-edge sampling. A replay cut costs the
// same as crossing one cell and never asks the physics cache for terrain.
export function iceWindow(ice) {
  const { pixels: stamp, width, minX, minS } = courseField([[0, 0, 0.82, 3.5]])
  const size = 320
  const pixels = new Uint8Array(size * size)
  const field = { pixels, width: size, height: size, scale: 1, move }
  function move(x, s) {
    const left = Math.round(x / 64) * 64 - 160
    const top = Math.round(s / 64) * 64 - 160
    if (field.minX === left && field.minS === top) return false
    field.minX = left
    field.minS = top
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
        for (let v = -15; v <= 15; v++)
          for (let u = -15; u <= 15; u++)
            pixels[offset + v * size + u] = Math.round(power * stamp[(v - minS) * width + u - minX])
      }
    return true
  }
  move(0, 0)
  return field
}
