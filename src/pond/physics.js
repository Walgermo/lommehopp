// Same 8 cm world units as the toy hill, z = -s. One four-bit input per
// tick, shared by the game, replay player and leaderboard verifier.
export const HZ = 120,
  DT = 1 / HZ,
  MAX_TICKS = 30 * HZ
export const ENTRY = 54,
  EXIT = 174,
  FINISH = 192,
  HALF_WIDTH = 10
export const GATES = Object.freeze(
  [-2.8, 3, -3.4, 3.5, -3.8].map((x, i) => Object.freeze({ s: 69 + 22 * i, x, half: 1.8 })),
)

// Same five timing lines as Classic. Local events add two blue bank
// alternatives. Each line pays once, even if both routes are in view.
export const BANK_BONUS = 25
// Open is the original local rule set. Ranked Classic never gets a variant.
export const FORMATS = Object.freeze(['sprint', 'precision', 'YB', 'BY'])

function fork(xs, first, banks) {
  return Object.freeze(
    GATES.map(({ s, half }, i) => {
      const x = xs[i]
      const bank = banks[i - first]
      if (bank == null) return Object.freeze({ s, x, half })
      return Object.freeze({ s, x, half: 1.35, bank: Object.freeze({ s, x: bank, half: 1.8 }) })
    }),
  )
}
const courses = {
  classic: GATES,
  bay: fork([-2, -0.7, -1.4, 0.6, -3.2], 1, [5.2, 6]),
  inlet: fork([2.5, -0.7, 1.3, 0.3, 2.2], 2, [-6, -5.4]),
  cape: fork([2, 1.1, -1.2, -2.2, 3.6], 1, [-3.6, 4]),
}
export const EVENTS = Object.freeze(Object.keys(courses).slice(1))
export function gatesFor(course) {
  if (course == null || course === 'classic') return GATES
  if (!EVENTS.includes(course)) throw RangeError('Unknown pond course')
  return courses[course]
}
export function targetGate(gate, x) {
  return gate.bank && Math.abs(x - gate.bank.x) < Math.abs(x - gate.x) ? gate.bank : gate
}

// Positive trim raises the tip. Angles and the two tolerances are in radians.
export const TRIM_MIN = -0.1,
  TRIM_MAX = 0.34,
  SWEET = 0.027,
  SAFE = 0.068

const { abs, atan, min, max, round } = Math
const clamp = (x, low, high) => min(high, max(low, x))
const grade = -17 / 43

// The last 14 units of the hill ease into a flat apron. Beyond the pond,
// round both ends of the snow ramp to keep the ski in contact.
export function height(s) {
  if (s < 36) return 17 + grade * s
  if (s < 50) return (-grade * (50 - s) ** 2) / 28
  const t = clamp((s - EXIT) / 12, 0, 1)
  return 1.15 * t * t * (3 - 2 * t)
}

export function slope(s) {
  if (s < 36) return grade
  if (s < 50) return (grade * (50 - s)) / 14
  const t = clamp((s - EXIT) / 12, 0, 1)
  return (1.15 * t * (1 - t)) / 2
}

export function courseRun(course, format = 'open') {
  gatesFor(course)
  const r = createRun()
  if (format !== 'open') {
    if (!EVENTS.includes(course) || !FORMATS.includes(format)) throw RangeError('Invalid pond event')
    r.format = format
  }
  if (course !== 'classic') r.course = course
  return r
}

export function createRun() {
  return {
    tick: 0,
    phase: 'snow',
    s: 0,
    x: 0,
    y: height(0),
    v: 10,
    vx: 0,
    vy: 10 * grade,
    pitch: atan(grade),
    roll: 0,
    yaw: 0,
    trim: 0.088,
    target: 0.088,
    danger: 0,
    distance: 0,
    perfect: 0,
    score: 0,
    gatePoints: 0,
    finishPoints: 0,
    hits: 0,
    combo: 1,
    results: [],
    // Keep contact history out of the public gate results.
    crossings: [],
    entryAt: 0,
    exitAt: 0,
    crashAt: 0,
    crash: null,
    done: false,
    success: false,
  }
}

export function step(r, mask) {
  if (r.done) return
  r.tick++
  if (r.crash) splash(r)
  else if (r.phase === 'water') skim(r, mask)
  else ski(r, mask)
}

const direction = (mask, bit) => ((mask >> (bit + 1)) & 1) - ((mask >> bit) & 1)

function steer(r, turn) {
  const water = r.phase === 'water'
  // Catch an edge, then let the ski coast a short way after release.
  r.vx += (turn * r.v * (water ? 0.45 : 0.33) - r.vx) * DT * (water ? 5.8 : 8)
  r.x += r.vx * DT
  const limit = HALF_WIDTH - (r.success ? 0.45 : 1)
  if (!water && abs(r.x) > limit) {
    r.x = Math.sign(r.x) * limit
    r.vx = 0
  }
  r.yaw = atan(r.vx / r.v)
  r.roll += (turn * 0.22 + r.yaw * 0.3 - r.roll) * DT * 8
}

function ski(r, mask) {
  const exit = r.success
  const tuck = !exit && direction(mask, 0) < 0
  const friction = exit ? 0.5 : tuck ? 0.15 : 0.62
  r.v += (-9.81 * slope(r.s) - friction - abs(r.vx) * 0.07) * DT
  steer(r, exit ? 0 : direction(mask, 2))
  r.s = min(exit ? FINISH : ENTRY, r.s + r.v * DT)
  r.y = height(r.s)
  r.vy = slope(r.s) * r.v
  const lift = exit ? 1 - min(1, (r.s - EXIT) / 4) : clamp((r.s - 48) / 6, 0, 1)
  r.pitch = atan(slope(r.s)) + lift * r.trim
  if (!exit && r.s === ENTRY) {
    r.phase = 'water'
    r.entryAt = r.tick
  } else if (r.s === FINISH) {
    r.phase = 'finish'
    r.done = true
  }
}

function skim(r, mask) {
  const s = r.s,
    x = r.x
  steer(r, direction(mask, 2))
  // Less planing lift at lower speed. Carving narrows the supporting
  // footprint and adds drag. Releasing both keys leaves a slow nose drop.
  const carve = (r.vx / (r.v * 0.45)) ** 2
  r.trim = clamp(r.trim + (direction(mask, 0) * 0.25 - 0.0038) * DT, TRIM_MIN, TRIM_MAX)
  r.target = 0.08 + (20.5 - r.v) * 0.01 + 0.022 * carve
  const error = abs(r.trim - r.target)
  const load = error / SAFE
  r.v -= (0.96 + 0.29 * carve + 0.25 * load ** 2) * DT
  r.s = min(EXIT, s + r.v * DT)
  // Give the player time to recover from a short dip or a banked turn.
  r.danger = clamp(r.danger + clamp(4 * (load - 1), -1.6, 2.2) * DT, 0, 1)
  const shore = min(1, (r.s - ENTRY) / 2, (EXIT - r.s) / 4)
  const y = shore * (0.22 * r.trim - 0.26 * r.danger)
  r.vy = (y - r.y) * HZ
  r.y = y
  r.pitch = r.trim
  r.distance = r.s - ENTRY
  if (error <= SWEET) r.perfect += r.s - s
  const gate = gatesFor(r.course)[r.results.length]
  if (gate && r.s >= gate.s) {
    // Judge the ski where its centre actually crossed the buoy line.
    const crossing = x + ((r.x - x) * (gate.s - s)) / (r.s - s)
    r.crossings.push(crossing)
    const target = targetGate(gate, crossing)
    passGate(r, abs(crossing - target.x), target.half, target === gate.bank)
  }
  r.score = round(r.distance * 10 + r.perfect * 5) + r.gatePoints

  // The exit ramp supports the ski even on the last possible tick.
  if (r.s === EXIT) {
    r.phase = 'exit'
    r.exitAt = r.tick
    r.success = true
    r.danger = 0
    r.finishPoints = 600 + round(20 * r.v)
    // Stop the sprint clock at the far bank, before the automated rollout.
    if (r.format === 'sprint') r.finishPoints += sprintBonus(r.exitAt)
    r.score += r.finishPoints
    return
  }

  if (abs(r.x) >= HALF_WIDTH - 0.45) r.crash = 'edge'
  else if (r.v < 7.2) r.crash = 'slow'
  else if (r.danger === 1) r.crash = r.trim < r.target ? 'dive' : 'stall'
  if (r.crash) {
    r.phase = 'splash'
    r.crashAt = r.tick
  }
}

export function gatePoints(hit, center, multiplier, bank = false) {
  return (center ? 250 : hit ? 150 : 0) * multiplier + (bank && hit ? BANK_BONUS : 0)
}

export function nextMultiplier(multiplier) {
  return min(3, multiplier + 0.5)
}

export function sprintBonus(tick) {
  return max(0, round(((12 * HZ - tick) * 500) / HZ))
}

export function forkBonus(r, index, bank, center) {
  if (!r.format) return bank ? BANK_BONUS : 0
  if (!center || r.format === 'sprint') return 0
  const gates = gatesFor(r.course)
  if (!gates[index].bank) return 0
  if (r.format === 'precision') return bank ? 125 : 50
  const fork = gates[index - 1].bank ? 1 : 0
  return r.format[fork] === (bank ? 'B' : 'Y') ? 125 : 0
}

function passGate(r, offset, half, bank) {
  const hit = offset <= half
  const center = offset <= half / 3
  const multiplier = r.combo
  const points =
    gatePoints(hit, center, multiplier) + (hit ? forkBonus(r, r.results.length, bank, center) : 0)
  r.results.push({ hit, center, points, tick: r.tick, multiplier })
  if (hit) r.hits++
  r.gatePoints += points
  r.combo = hit ? nextMultiplier(multiplier) : 1
}

function splash(r) {
  const age = (r.tick - r.crashAt) * DT
  r.v *= 0.95
  r.vx *= 0.95
  r.s = min(EXIT, r.s + r.v * DT)
  r.x = clamp(r.x + r.vx * DT, -HALF_WIDTH + 0.4, HALF_WIDTH - 0.4)
  // Tip over in one piece, then bob back up on a damped spring.
  const depth = 0.82 - 0.38 * clamp((age - 0.5) / 0.52, 0, 1)
  r.vy += (-31 * (r.y + depth) - 3.6 * r.vy) * DT
  r.y += r.vy * DT
  const tilt = r.crash === 'stall' ? 1 : -1
  const tumble = 1 - Math.exp(-age * 3.2) * Math.cos(7 * age)
  r.pitch = r.trim + (tilt * 0.88 - r.trim) * tumble
  if (r.crash === 'edge') r.roll += (Math.sign(r.x) * 1.02 - r.roll) * 7 * DT
  r.done = age >= 1.4
}
