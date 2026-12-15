// An open flank, sampled at absolute coordinates. Only the visible patches are
// rendered. Keys do not depend on visitation order, LOD or the camera.
import { HZ, SECOND, clamp, makeShoots } from './physics.js'
import { mountainName, validSeed } from './freeride.js'
export const LIMIT = Math.ceil((600 * 0.5 * HZ) / SECOND)
export const PATCH = 168
export const remaining = (tick) => Math.max(0, Math.ceil(600 - (tick * 2 * SECOND) / HZ))
const { sin, cos, abs, tanh, hypot, floor, imul } = Math
const smooth = (t) => clamp(t) ** 2 * (3 - 2 * clamp(t))
function mix(a, b, c) {
  let x = a ^ imul(b, 1597334677) ^ imul(c, 3812015801)
  x = imul(x ^ (x >>> 16), 0x7feb352d)
  x = imul(x ^ (x >>> 15), 0x846ca68b)
  return (x ^ (x >>> 16)) >>> 0
}
export function createDescent(seed) {
  if (!validSeed(seed)) throw new RangeError('Ugyldig fjellkode')
  const a = mix(seed, 1, 1) * 1.46e-9,
    b = mix(seed, 2, 1) * 1.46e-9,
    c = mix(seed, 3, 1) * 1.46e-9
  const treeline = 280 + sin(a) * 75
  // Cross-bedded gneiss shelves: the strike is oblique to the descent.
  // Each band breaks into buttresses and lower, skiable shoulders. A steep
  // convex lip loses contact with the plate and the rider goes ballistic.
  const strike = 0.27 * sin(a) + 0.16
  function shelf(x, s) {
    const along = s + x * strike + 5 * sin(x * 0.069 + b + s * 0.012) + 2 * sin(x * 0.19 + 0.043 * s + c)
    const k = floor((along + 12) / 126)
    const d = along - 126 * k - 69 - 11 * sin(k * 3.41 + c)
    const face = sin(0.059 * x + 3.9 * k + b) + 0.43 * sin(0.115 * x + 1.85 * k + c)
    const cliff = smooth((face + 0.55) / 1.38)
    const height = 1.65 + (5.3 + 2.2 * sin(k * 4.31 + a)) * cliff
    const u = d + 0.42 * cliff * sin(1.1 * x + c)
    return height * (0.5 - 0.5 * tanh(u / (6.4 - 5.33 * cliff))) * smooth((d + 54) / 49)
  }
  const height = (x, s) => {
    const f = smooth((s + 3) / 38)
    const broad = 3.9 * sin(0.022 * x + 0.015 * s + a) + 2.44 * cos(0.036 * x - 0.023 * s + c)
    const roll =
      1.4 * sin(0.065 * s + b + 0.81 * sin(0.063 * x)) +
      0.79 * sin(0.11 * x + 0.047 * s + a) +
      0.34 * cos(0.187 * x - 0.13 * s + c)
    const top = -0.363 * s - 21 * tanh(s / 43) * smooth((s + 8) / 9)
    return (
      top + f * (broad + roll + shelf(x, s) + 0.084 * sin(0.45 * x + 0.26 * s) * cos(0.32 * x - 0.18 * s))
    )
  }
  const slope = (x, s) => [
    (height(x + 0.05, s) - height(x - 0.05, s)) * 10,
    (height(x, s + 0.05) - height(x, s - 0.05)) * 10,
  ]
  const exposure = (s, x = 0) =>
    1 -
    smooth((s - treeline) / 135) *
      smooth(
        0.62 + 0.58 * sin(0.0091 * s + a + 0.76 * sin(x * 0.024)) + 0.27 * cos(x * 0.057 + 0.017 * s + c),
      )
  const ice = (x, s) =>
    smooth((cos(0.087 * x - 0.029 * s + a) + 0.54 * sin(0.13 * x + 0.06 * s + c) - 0.97) * 2) * smooth(s / 32)
  const powder = (x, s) =>
    clamp(
      0.29 +
        0.22 * cos(0.045 * x + 0.04 * s + c) +
        0.21 * sin(0.096 * x - 0.014 * s + b) +
        0.12 * sin(0.19 * x + 0.074 * s + a),
      0.06,
      0.88,
    ) *
    (1 - 0.89 * ice(x, s))
  const cache = new Map()
  function chunk(i, j) {
    const key = i + '/' + j
    if (cache.has(key)) return cache.get(key)
    let state = mix(seed, i, j)
    const random = () => (state = (imul(state, 1664525) + 1013904223) >>> 0) / 4294967296
    const obstacles = []
    // Irregular islands of spruce, sparse birches and weathered glacial erratics.
    for (let k = 0; k < 28; k++) {
      const cx = i * PATCH + random() * PATCH,
        cs = j * PATCH + random() * PATCH
      if (cs < 15) continue
      const pine = cs > treeline && random() > 0.18 + exposure(cs, cx) * 0.82
      if (!pine && random() > 0.43) continue
      const n = pine ? 2 + floor(random() * 7) : 1 + floor(random() * 3)
      for (let l = 0; l < n; l++) {
        const x = cx + (random() - 0.5) * (pine ? 25 : 13),
          s = cs + (random() - 0.5) * 19
        const rad = pine ? 0.32 + random() * 0.78 : 0.64 + random() ** 2 * 3.35
        if (
          s < 38 ||
          (s < 105 && abs(x) < 9) ||
          obstacles.some((o) => hypot(x - o[0], s - o[1]) < o[3] + rad + 0.86)
        )
          continue
        if (pine && slope(x, s)[1] < -0.91) continue
        obstacles.push([
          x,
          s,
          pine ? 'pine' : 'rock',
          rad,
          pine ? 4.7 + rad * 6.6 : rad * (0.54 + random() * 0.63),
        ])
      }
    }
    const shoots = makeShoots(obstacles, height, true)
    for (const b of shoots) b.id = (j * 65536 + i + 32768) * 512 + b.id
    const block = { key, i, j, obstacles, shoots, rand: state }
    if (cache.size >= 32) cache.delete(cache.keys().next().value)
    cache.set(key, block)
    return block
  }
  let ix, iz
  const m = {
    free: true,
    endless: true,
    limit: LIMIT,
    LENGTH: Infinity,
    seed,
    treeline,
    name: mountainName(seed),
    height,
    slope,
    powder,
    ice,
    exposure,
    center: () => 0,
    width: () => Infinity,
    gate: 0,
    chunk,
    obstacles: [],
    trees: [],
    shoots: [],
    focus,
  }
  function focus(x, s) {
    const i = floor(x / 42),
      j = floor(s / 42)
    if (ix === i && iz === j) return
    ix = i
    iz = j
    const obs = [],
      branches = []
    for (let u = floor((42 * i - 70) / PATCH); u <= floor((42 * i + 112) / PATCH); u++)
      for (let v = floor((42 * j - 48) / PATCH); v <= floor((42 * j + 120) / PATCH); v++) {
        const q = chunk(u, v)
        for (const o of q.obstacles)
          if (abs(o[0] - 42 * i - 21) < 80 && abs(o[1] - 42 * j - 21) < 85) obs.push(o)
        for (const t of q.shoots)
          if (abs(t.x - 42 * i - 21) < 66 && abs(t.s - 42 * j - 21) < 80) branches.push(t)
      }
    m.obstacles = obs
    m.shoots = branches
    m.trees = obs.filter((o) => o[2] === 'pine')
  }
  focus(0, 0)
  return m
}
