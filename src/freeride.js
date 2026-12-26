// One 6-digit code defines the entire mountain, including the snow pack.
// No clock, rendering state or ambient RNG enters the ranked simulation.
import { createRun, step, clamp, makeShoots } from './physics.js'
import { freerideCandidates, freezeMountainObstacles } from './contact.js'
const { abs, sin, cos, tanh, min, max, round, exp } = Math
const bell = (x) => exp(-x * x)
const fade = (x) => clamp(x) ** 2 * (3 - 2 * clamp(x))
const LENGTH = 840
export const validSeed = (n) => Number.isInteger(n) && n >= 100000 && n <= 999999
export function dailySeed(date = new Date()) {
  const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Oslo' }).format(date)
  return 100000 + ((Math.imul(Number(day.replaceAll('-', '')), 2654435761) >>> 0) % 900000)
}
export function mountainName(seed) {
  const prefix = [
    'Ravn',
    'Frost',
    'Is',
    'Skavl',
    'Storm',
    'Bjørn',
    'Lyn',
    'Måne',
    'Snø',
    'Dals',
    'Sol',
    'Troll',
    'Varg',
    'Ørne',
    'Vind',
    'Falk',
  ]
  const suffix = [
    'egga',
    'tinden',
    'ryggen',
    'hornet',
    'skaret',
    'høa',
    'fjellet',
    'kollen',
    'toppen',
    'nuten',
    'breen',
  ]
  return prefix[seed % prefix.length] + suffix[Math.floor(seed / prefix.length) % suffix.length]
}
export function createMountain(seed, attempt = 0) {
  if (!validSeed(seed)) throw new RangeError('Ugyldig fjellkode')
  let state = seed + attempt * 131071
  const random = () => (state = (Math.imul(1664525, state) + 1013904223) >>> 0) / 4294967296
  const a = random() * 6.28,
    b = random() * 6.28,
    c = random() * 6.28
  const treeline = 305 + random() * 112
  const grade = 0.31 + 0.085 * random()
  const center = (s) => fade(s / 100) * (6.8 * sin(0.016 * s + a) + 3.6 * cos(0.031 * s + b))
  const exposure = (s) => 1 - fade((s - treeline + 24) / 88) * (0.68 + 0.26 * cos(0.044 * s + c))
  const width = (s) => 18 + 10 * exposure(s) + 4 * sin(s * 0.031 + a) + 7 * fade((s - 764) / 64)
  // A wind lip on each convex shoulder. Their centres wander between the two sides.
  const ribs = Array.from({ length: 10 }, (_, i) => {
    const s = i * 84 + 34 + random() * 18
    return {
      s,
      x: center(s) + (i % 2 ? 1 : -1) * (random() * 12 - 2),
      h: 1.4 + random() * 1.5,
      w: 6 + random() * 7,
      angle: random() * 0.5 - 0.25,
    }
  })
  const rib = (s) => ribs[clamp(Math.floor(s / 84), 0, 9)]
  const ice = (x, s) => {
    const d = rib(s)
    return 0.93 * bell((s - d.s + 16) / 16) * bell((x + d.x * 0.7 + 2 * sin(s * 0.09)) / 4)
  }
  const powder = (x, s) => {
    const dx = abs(x - center(s)),
      d = rib(s)
    return clamp(
      0.07 +
        0.74 * bell((s - d.s - 15) / 19) * bell((x - d.x - 3) / 5) +
        0.16 * fade((dx - 5) / 12) +
        0.91 * fade((dx - width(s) + 6) / 6),
    )
  }
  const height = (x, s) => {
    // Rounded summit, steep headwall, open bowl, forest and a horizontal runout.
    const u = min(s, LENGTH),
      start = fade(u / 28),
      end = fade((LENGTH - u) / 66)
    const base = -grade * (u - max(0, u - LENGTH + 60) ** 2 / 120) - 22 * tanh(u / 41) * fade((u + 9) / 12)
    const dx = x - center(u),
      edge = max(0, abs(dx) - width(u) + 6)
    const d = rib(u),
      t = u - d.s
    const lip = d.h * bell((t + d.angle * (x - d.x)) / 7) * bell((x - d.x) / d.w) * fade((32 - abs(t)) / 8)
    const swale =
      2.75 * sin(0.047 * u + b) +
      1.12 * sin(0.091 * u + c) +
      0.71 * sin(0.14 * x + 0.078 * u + a) +
      0.39 * cos(0.23 * x - 0.093 * u + b)
    const bank = min(9, edge * edge * 0.054) + min(3, 0.005 * dx * dx)
    const shoulder =
      fade((abs(dx) - 13) / 27) *
      (4 * sin(0.27 * x + 0.061 * u + b) + 2 * cos(0.47 * x - 0.19 * u) + 1.3 * sin(0.89 * x + 0.22 * u + c))
    return base + end * (start * (swale + lip + bank) + shoulder)
  }
  const slope = (x, s) => [
    (height(x + 0.05, s) - height(x - 0.05, s)) * 10,
    (height(x, s + 0.05) - height(x, s - 0.05)) * 10,
  ]
  const obstacles = []
  const m = {
    free: true,
    seed,
    name: mountainName(seed),
    LENGTH,
    treeline,
    gate: center(LENGTH),
    center,
    width,
    exposure,
    height,
    slope,
    ice,
    powder,
    obstacles,
    shoots: [],
  }
  // Reserve a natural low-risk descent. Simulate the actual plate first so
  // the channel curves with the contours rather than cutting a straight road.
  const ghost = createRun(0, m),
    path = []
  while (ghost.status === 'running') {
    step(ghost, 0, m)
    path[round(ghost.s)] = ghost.x
  }
  if (ghost.status !== 'finished' && attempt < 4) return createMountain(seed, attempt + 1)
  for (let s = 26; s < LENGTH - 36; s += 9 + random() * 12) {
    const side = random() < 0.5 ? -1 : 1
    for (let k = 0, n = 1 + Math.floor(random() * 3); k < n; k++) {
      const at = s + random() * 6
      const pine = at > treeline && random() < 0.77
      const rad = pine ? 0.38 + random() * 0.61 : 0.64 + random() * 1.72
      const x = clamp(center(at) + (k === 1 ? -side : side) * (1 + random() * (width(at) - 1)), -37, 37)
      if (
        abs(x - (path[round(at)] ?? 0)) < (pine ? 3.3 : rad + 1.48) ||
        obstacles.some((o) => Math.hypot(o[0] - x, o[1] - at) < rad + o[3] + 1.1)
      )
        continue
      obstacles.push([
        x,
        at,
        pine ? 'pine' : 'rock',
        rad,
        pine ? 5 + random() * 6 : rad * (0.69 + random() * 0.81),
      ])
    }
  }
  for (let s = 4; s < treeline; s += 5 + random() * 6) {
    for (const sign of [-1, 1]) {
      const r = 2 + random() * 4
      obstacles.push([
        center(s) + sign * (width(s) + r + random() * 6),
        s,
        'rock',
        r,
        r * (0.6 + random() * 1.5),
      ])
    }
  }
  m.shoots = makeShoots(obstacles, height)
  m.trees = obstacles.filter((o) => o[2] === 'pine')
  freezeMountainObstacles(obstacles)
  return m
}

export function startFree(start, m) {
  return {
    ...createRun(start, m),
    points: 0,
    chain: 0,
    lastMove: -1000,
    trick: '',
    award: 0,
    turn: 0,
    prevSide: 0,
    turnX: 0,
    turnS: 0,
  }
}
export const CHAIN_TICKS = 325

export function stepFree(r, dir, m) {
  if (r.status !== 'running') return
  const from = r.s,
    flight = r.flight,
    popped = r.hopLaunch
  m.focus?.(r.x, r.s)
  step(r, dir, m)
  if (r.status === 'crash') return
  // A bank in mid-air or a collision before touchdown cannot set a length record.
  if (m.alpine && flight && (r.air === 0 || r.rockTap?.tick === r.tick))
    r.longest = Math.max(r.longest, flight)
  if (r.tick - r.lastMove > CHAIN_TICKS) r.chain = 0
  function award(name, base, skill) {
    if (m.endless && m.version >= 4) {
      // A pair of landings can start a line. Alternate skills to climb
      // past ×1.25 and to keep ×2. Only short, repeated manual hops
      // lose value under v5. Natural flights still pay the full award.
      const repeat = r.chain >= 2 && r.lastSkill === skill
      r.chain = repeat ? max(2, r.chain - 1) : min(5, r.chain + 1)
      r.lastSkill = skill
      r.repeated = repeat
      if (m.version >= 5 && repeat && skill === 'air' && popped && flight < 18) base *= 0.35
    } else r.chain = min(5, r.chain + 1)
    r.award = round(base * (1 + 0.25 * (r.chain - 1)))
    r.points += r.award
    r.trick = name
    r.lastMove = r.tick
  }
  if (flight >= 3 && r.air === 0 && r.touchdown < 0.83)
    award(r.touchdown < 0.32 ? 'Myk landing' : 'Landing', flight * 6 * (1 - 0.7 * r.touchdown), 'air')
  if (r.v > 8)
    for (const [x, s, type, rad, h] of freerideCandidates(m.obstacles, r.s, from)) {
      if (s <= from || s > r.s || r.air > h) continue
      const gap = abs(r.x - x) - rad - 0.22
      if (gap > 0 && gap < 1.1)
        award(type === 'rock' ? 'Steinkant' : 'Mellom trær', 35 + 60 * (1 - gap / 1.1), 'pass')
    }
  // Real lateral travel and loaded edges are needed. Tapping keys in a
  // straight line or holding a single edge doesn't build a chain.
  const side = Math.sign(r.lean)
  if (r.air === 0 && abs(r.lean) > 0.42 && r.v > 6 && r.load > 0.1) {
    if (Math.sign(r.turn) !== side) {
      r.turn = 0
      r.turnX = r.x
      r.turnS = r.s
    }
    r.turn += r.lean * (r.s - from)
    if (side !== r.prevSide && abs(r.turn) > 2.6 && (r.x - r.turnX) * side > 1.15 && r.s - r.turnS > 4) {
      award(r.prevSide ? 'S-sving' : 'Skjær', 50, 'carve')
      r.prevSide = side
    }
  }
  if (m.endless) {
    if (m.version >= 5 && from < 182) scoreFork(r, m, from)
    if (r.tick >= m.limit) r.status = 'finished'
  } else if (r.status === 'finished') r.points += 100
}

// The summit fork is a single line choice. Carry a side lane between the
// pennants, then settle the ski. A long drop may land beyond the second gate.
export const forkEntry = 84,
  forkExit = 124,
  inner = 16,
  outer = 42,
  forkBonus = 300
function scoreFork(r, m, from) {
  if (r.s < forkEntry || r.exitTick) return
  const side = abs(r.x) >= inner && abs(r.x) <= outer ? Math.sign(r.x) * m.wind : 0
  if (from < forkEntry) r.line = side
  if (!r.line || r.missedLine) return
  if (r.line !== side || r.snowLoad > 0.38 || r.rockTap?.tick === r.tick) {
    r.missedLine = true
    return
  }
  if (r.s < forkExit || r.air) return
  if (r.touchdown > 0.45 || r.v < 6) {
    r.missedLine = true
    return
  }
  r.exitTick = r.tick
  r.points += forkBonus
}
