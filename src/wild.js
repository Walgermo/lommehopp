// An open flank, sampled at absolute coordinates. Only the visible patches are
// rendered. Keys do not depend on visitation order, LOD or the camera.
import { HZ, SECOND, clamp } from './physics.js'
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
export const TOUR_VERSION = 4
export const TOUR_BOARD = 'tur' + TOUR_VERSION
export function createDescent(seed, version = TOUR_VERSION) {
  const alpine = version >= 3
  const lines = version >= 4
  if (!validSeed(seed)) throw new RangeError('Ugyldig fjellkode')
  const a = mix(seed, 1, 1) * 1.46e-9,
    b = mix(seed, 2, 1) * 1.46e-9,
    c = mix(seed, 3, 1) * 1.46e-9
  // The entire tour stays above the tree line. Ridges can drift across x
  // without a preferred centre line, even thousands of metres into a run.
  const flank = 0.655 + 0.036 * sin(a + c)
  // Cross-bedded gneiss shelves: the strike is oblique to the descent.
  // Each band breaks into buttresses and lower, skiable shoulders. A steep
  // convex lip loses contact with the plate and the rider goes ballistic.
  const strike = 0.27 * sin(a) + 0.16
  // Wind scours the upwind chute and deposits a deep bowl in the lee.
  // The middle of the face retains the old release and broken shelves.
  // Offset later forks so a long traverse still offers both choices.
  const wind = mix(seed, 0, 4) & 1 ? 1 : -1
  function line(x, s) {
    if (s <= 58 || abs(x) <= 12) return 0
    const offset = 8 * smooth((s - 150) / 120) * smooth((abs(x) - 12) / 18) * sin(0.013 * s + b)
    const lateral = (x - offset) % 106
    const dx = lateral > 53 ? lateral - 106 : lateral < -53 ? lateral + 106 : lateral
    const d = abs(dx)
    if (d <= 12 || d >= 51) return 0
    const scale = smooth((s - 58) / 54) * smooth((d - 12) / 14) * smooth((51 - d) / 16)
    return (dx < 0 ? -wind : wind) * scale
  }
  function shelf(x, s, channel) {
    const along = s + x * strike + 5 * sin(x * 0.069 + b + s * 0.012) + 2 * sin(x * 0.19 + 0.043 * s + c)
    // Retain the opening shoulder. Below it, closer-spaced shelves have
    // the same height and takeoff profile, with room to skirt either end.
    const spacing = alpine ? 101 : 126
    const k = floor((along + (alpine ? 0 : 12)) / spacing)
    const d = along - spacing * k - 69 - 17 * sin(k * 3.41 + c)
    const face = sin(0.059 * x + 3.9 * k + b) + 0.43 * sin(0.115 * x + 1.85 * k + c)
    const rough = smooth((face + 0.55) / 1.38)
    const cliff = rough + abs(channel) * ((channel > 0 ? 1 : 0) - rough)
    const height = 1.72 + (6.5 + 2.8 * sin(k * 4.31 + a)) * cliff
    const u = d + 0.42 * cliff * sin(1.1 * x + c)
    const fade = alpine ? smooth((spacing * (k + 1) - along) / 6) : 1
    return (
      fade *
      height *
      (0.5 - 0.5 * tanh(u / (6.4 - 5.33 * cliff))) *
      smooth((d + (alpine ? 49 : 61)) / (alpine ? 44 : 56))
    )
  }
  // Snow deposited on the lee side of each oblique rib forms a rounded
  // cushion. Use the same drift map for ski contact and surface shading.
  const lee = (x, s) => smooth((sin(0.074 * x - 0.031 * s + b + 0.65 * sin(0.057 * s + a)) + 0.53) * 0.7)
  const height = (x, s) => {
    const f = smooth((s + 3) / 38)
    const broad = 3.9 * sin(0.022 * x + 0.015 * s + a) + 2.44 * cos(0.036 * x - 0.023 * s + c)
    const roll =
      1.4 * sin(0.065 * s + b + 0.81 * sin(0.063 * x)) +
      0.79 * sin(0.11 * x + 0.047 * s + a) +
      0.34 * cos(0.187 * x - 0.13 * s + c)
    const top = -0.363 * s - 21 * tanh(s / 43) * smooth((s + 8) / 9)
    // Keep the convex release at the summit. As it rolls away the grade
    // settles near 33 degrees and changes over long, open snowfields.
    const run = Math.max(0, s - 18)
    const down = run - 25 * tanh(run / 25)
    const face = (flank - 0.363) * down + 6.2 * (sin(0.015 * down + a) - sin(a))
    const channel = lines ? line(x, s) : 0
    const ribs =
      3.3 * sin(0.038 * x + 0.014 * s + b + 0.51 * cos(0.023 * s + a)) +
      1.32 * cos(0.079 * x - 0.018 * s + c) +
      0.74 * lee(x, s)
    return (
      top -
      face +
      smooth(run / 65) * ribs +
      f *
        (broad + roll + shelf(x, s, channel) + 0.084 * sin(0.45 * x + 0.26 * s) * cos(0.32 * x - 0.18 * s)) +
      (channel < 0 ? 2.2 * channel : 0)
    )
  }
  const slope = (x, s) => [
    (height(x + 0.05, s) - height(x - 0.05, s)) * 10,
    (height(x, s + 0.05) - height(x, s - 0.05)) * 10,
  ]
  const exposure = (s, x = 0) => 1 - 0.27 * lee(x, s)
  function ice(x, s, channel = lines ? line(x, s) : 0) {
    const base =
      smooth((cos(0.087 * x - 0.029 * s + a) + 0.54 * sin(0.13 * x + 0.06 * s + c) - 0.97) * 2) *
      smooth(s / 32)
    return channel > 0 ? Math.max(base, channel * 0.75) : base * (1 + channel)
  }
  function powder(x, s) {
    const channel = lines ? line(x, s) : 0
    return (
      clamp(
        0.29 +
          0.22 * cos(0.045 * x + 0.04 * s + c) +
          0.21 * sin(0.096 * x - 0.014 * s + b) +
          0.12 * sin(0.19 * x + 0.074 * s + a) +
          smooth((s - 18) / 48) * (0.31 * lee(x, s) - 0.045),
        0.06 + Math.max(0, -channel) * 0.63,
        0.88,
      ) *
      (1 - 0.89 * ice(x, s, channel))
    )
  }
  const cache = new Map()
  function chunk(i, j) {
    const key = i + '/' + j
    if (cache.has(key)) return cache.get(key)
    let state = mix(seed, i, j)
    const random = () => (state = (imul(state, 1664525) + 1013904223) >>> 0) / 4294967296
    const obstacles = []
    // Broken ribs of exposed bedrock and smaller frost-shattered blocks
    // downslope. Keep broad gaps between groups for traverses and landings.
    for (let k = 0; k < 13; k++) {
      const cx = (i + random()) * PATCH,
        cs = (j + random()) * PATCH
      if (cs < 18) continue
      const ridge = random() > 0.56 + 0.28 * lee(cx, cs)
      const n = ridge ? 4 + floor(random() * 3) : 1 + floor(random() * 3)
      const size = ridge ? 2.4 + 1.95 * random() : 0.77 + 1.32 * random()
      for (let l = 0; l < n; l++) {
        const dx = (random() - 0.5) * (ridge ? 27 : 10)
        const x = cx + dx,
          s = cs - dx * strike + (random() - 0.5) * 8 + 1.4 * l
        const rad = size * (1 - (0.54 * l) / n) * (0.76 + 0.44 * random())
        if (
          s < 32 ||
          (s < 104 && abs(x) < 10 + rad) ||
          obstacles.some((o) => hypot(x - o[0], s - o[1]) < (o[3] + rad) * 0.87)
        )
          continue
        obstacles.push([x, s, 'rock', rad, rad * (ridge ? 1.1 + random() * 0.63 : 0.63 + random() * 0.43)])
      }
    }
    // Bury isolated scree first. Thin entire clusters in sheltered pockets.
    // Filtering after placement keeps the surviving rocks fixed across LOD.
    const exposed = alpine
      ? obstacles.filter(
          ([x, s, , radius]) =>
            radius > 1.24 &&
            (!lines || abs(line(x, s)) < (s < 258 ? 0.3 : 0.93)) &&
            sin(0.048 * x + 0.09 * s + a) + 0.6 * cos(0.035 * s + b) > -0.71,
        )
      : obstacles
    const block = { key, i, j, obstacles: exposed, shoots: [] }
    if (cache.size >= 32) cache.delete(cache.keys().next().value)
    cache.set(key, block)
    return block
  }
  let ix, iz
  const m = {
    free: true,
    version,
    wind,
    alpine,
    endless: true,
    limit: LIMIT,
    LENGTH: Infinity,
    seed,
    treeline: Infinity,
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
    const obs = []
    for (let u = floor((42 * i - 70) / PATCH); u <= floor((42 * i + 112) / PATCH); u++)
      for (let v = floor((42 * j - 48) / PATCH); v <= floor((42 * j + 120) / PATCH); v++) {
        const q = chunk(u, v)
        for (const o of q.obstacles)
          if (abs(o[0] - 42 * i - 21) < 80 && abs(o[1] - 42 * j - 21) < 85) obs.push(o)
      }
    m.obstacles = obs
  }
  focus(0, 0)
  return m
}
