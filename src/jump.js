// A curved inrun, horizontal distance measured from the edge of the table.
import { clamp, DT, METRE, SECOND, createRun } from './physics.js'
import { venue } from './jump-hills.js'
export const HILL = 0.4,
  EDGE = 66 * HILL
const V = Math.sqrt(HILL)
const { min, max, hypot, atan, atan2, cos, sin, abs, exp } = Math
const square = (x) => x * x
// Integrate a linear transition in gradient.
function bend(x, len) {
  return x <= 0 ? 0 : x < len ? (x * x) / (2 * len) : x - len * 0.5
}
export function profile(s, hill = venue.hill) {
  return HILL * template(s / HILL, hill)
}
function template(s, hill) {
  const d = s - 66
  if (d > 0 && hill.knoll)
    return (
      -36.12 -
      3.2 -
      hill.slope * d -
      hill.curve * bend(d, 29) +
      (hill.slope + hill.curve - 0.02) * bend(d - hill.knoll, hill.runout)
    )
  return s <= 66
    ? -0.7 * s + 0.56 * bend(s - 36, 24)
    : -36.12 - 3.2 - 0.46 * d - 0.24 * bend(d, 29) + 0.68 * bend(d - 77, 65)
}
export function grade(s, hill = venue.hill) {
  s /= HILL
  const d = s - 66
  if (d > 0 && hill.knoll)
    return (
      -hill.slope -
      hill.curve * clamp(d / 29) +
      (hill.slope + hill.curve - 0.02) * clamp((d - hill.knoll) / hill.runout)
    )
  return d <= 0
    ? -0.7 + 0.56 * clamp((s - 36) / 24)
    : -0.46 - 0.24 * clamp(d / 29) + 0.68 * clamp((d - 77) / 65)
}
export function hill(x, s) {
  const a = abs(x),
    t = clamp((a - 8) / 13),
    d = clamp((s - EDGE) / 0.65)
  const bed = s > EDGE ? profile(s) + 3.2 * HILL * (1 - d) : profile(s)
  // Soften the decorative banks into the runout. Uniform ridges otherwise
  // repeat all the way to the horizon under grazing sunlight. The skier
  // follows profile(s) and grade(s), independent of this scenery.
  const detail = 1 - clamp((s - EDGE - 8) / 52)
  const wild =
    (3 * sin(x * 0.26 + s * 0.1) + 2 * sin(x * 0.42 - s * 0.2)) * (0.28 + 0.72 * detail) +
    0.22 * detail * sin(s * 1.3 + x)
  return (
    bed +
    t * (wild + min(15, 0.19 * (a - 8))) -
    clamp((a - 2.5) / 5) * clamp((EDGE + 4 - s) / 7) * max(0, 5.8 - 0.14 * s) +
    0.25 * exp(-square((a - 1.23) / 0.47)) * (0.87 + 0.13 * sin(s * 2.6 + x)) * clamp((EDGE - s) / 2) +
    detail * clamp((a - 4.4) / 2) * (0.066 * cos(3.8 * x + s * 1.3) + 0.074 * sin(x * 0.54 + 2 * s))
  )
}
// Repeatable course wind, in m/s. Positive values blow towards the runout
// or the skier's right. The same field drives the flags, HUD and server replay.
export function jumpWind(s, hill = venue.hill) {
  const d = Math.max(0, s - EDGE) * METRE
  // Sheltered tailwind over the target. The exposed ridge reverses
  // from a headwind to a following gust midway through the flight.
  if (hill.id === 'short') return { along: 0.16 + 0.22 * cos(1.85 * d), cross: 0.14 * sin(1.3 * d) }
  if (hill.id === 'ridge') return { along: -0.81 * cos(1.35 * d) - 0.18, cross: 0.42 * sin(2.1 * d) }
  return { along: -0.48 * Math.cos(1.07 * d) - 0.09, cross: -0.24 * Math.cos(1.64 * d) + 0.05 }
}

export function createJump(start = 0, hill = venue.hill) {
  const s = HILL * (10 - Math.round(clamp(start, -9, 9)))
  return {
    ...createRun(),
    jump: true,
    hill,
    s,
    y: profile(s, hill) + 0.48,
    pitch: atan(grade(s, hill)),
    cm: 0,
    gate: start + 10,
    took: false,
    trigger: null,
    kick: 0,
    rise: 0,
    quality: 0,
    angle: 0,
    trimLoss: 0,
    airSteps: 0,
    headwind: 0,
    tailwind: 0,
    impact: 0,
    error: 0,
  }
}
export function stepJump(r, input = 0) {
  if (r.status !== 'running') return
  const t = DT
  r.tick++
  r.ms = Math.round(r.tick * SECOND * 1000 * t)
  r.shock *= 0.91
  if (!r.took) {
    if (input === 2 && r.trigger === null) {
      r.trigger = r.s
      r.quality = exp(-square(((EDGE - r.trigger) / HILL - 3.1) / 4.15))
    }
    const a = atan(grade(r.s, r.hill))
    let speed = hypot(r.vy - r.kick, r.v)
    if (r.air > 0 && !r.rise) {
      r.vy -= 9.81 * t
      r.y += r.vy * t
      r.air = max(0, r.y - profile(r.s, r.hill))
      if (r.air) return
      speed = r.vy * sin(a)
      r.shock = 0.5
    }
    r.hard = 0.68
    r.load = cos(a) + (r.s > 36 * HILL && r.s < 60 * HILL ? (square(speed) * 0.56) / (24 * HILL * 9.81) : 0)
    speed += t * (-9.81 * sin(a) - 0.03 * 9.81 * r.load - (0.0018 / HILL) * square(speed))
    r.v = speed * cos(a)
    r.vy = speed * sin(a)
    r.s += t * r.v
    // The rubber body unloads while the tail is still supported. Ramp
    // the upward impulse over the final contact stroke, then carry its
    // velocity continuously into flight. Late inputs get less extension.
    const over = max(0, r.s - EDGE)
    if (r.trigger !== null) {
      const from = max(r.trigger, EDGE - 1.62)
      const phase = clamp((min(EDGE, r.s) - from) / max(0.56, EDGE - from - 0.18))
      const kick = 3.71 * V * r.quality * phase * phase * (3 - 2 * phase)
      r.rise += 0.5 * (kick + r.kick) * (t - over / r.v)
      r.kick = kick
      r.vy += kick
      r.load *= 1 - phase
    }
    r.y = profile(min(EDGE, r.s), r.hill) + r.rise
    r.pitch = atan(grade(min(EDGE, r.s), r.hill)) + atan(r.rise * 0.93)
    r.sink = 0.008
    r.throwL = r.throwR = 0.0025
    r.top = max(hypot(r.v, r.vy, r.vx), r.top)
    if (r.s >= EDGE) {
      r.took = true
      r.sink = r.throwL = r.throwR = 0
      r.load = 0
      if (r.trigger !== null) r.quality = r.kick / (3.71 * V)
      r.y += ((r.s - EDGE) * r.vy) / r.v
      r.air = r.y - profile(r.s, r.hill)
    }
    return
  }
  // The player's trim changes angle of attack. Lift acts normal to the
  // relative wind, drag along it. Excess trim stalls the wing.
  r.angle = clamp(r.angle + ((input === 2 ? 0 : input) * t * 1.13) / V, -1, 1)
  const wind = jumpWind(r.s, r.hill)
  const along = r.v - (wind.along * SECOND) / METRE
  const cross = r.vx - (wind.cross * SECOND) / METRE
  const speed = hypot(along, r.vy, cross),
    course = atan2(r.vy, along)
  const alpha = 0.14 - 0.32 * r.angle
  r.airSteps++
  r.headwind += min(0, wind.along)
  r.tailwind += max(0, wind.along)
  const deviation = abs(alpha - Math.PI / 12)
  r.trimLoss += clamp((deviation - 0.025) / 0.23 + (input ? 0.14 : 0))
  const lift =
    (square(speed) / HILL) *
    0.006 *
    clamp(alpha / 0.255, -0.35, 1) *
    exp(-square(max(0, alpha - 0.26) / 0.135))
  const drag = (square(speed) / HILL) * (0.0025 + 0.021 * square(alpha))
  r.v -= t * (drag * cos(course) + lift * sin(course))
  r.vy += t * (lift * cos(course) - drag * sin(course) - 9.81)
  r.vx -= t * ((drag * cross) / speed + 0.35 * cross)
  r.x += t * r.vx
  r.pitch += ((course + alpha - r.pitch) * 0.071) / V
  const before = r.air
  r.s += r.v * t
  r.y += r.vy * t
  r.air = max(0, r.y - profile(r.s, r.hill))
  r.flight = r.s - EDGE
  r.longest = r.flight
  r.top = max(r.top, hypot(r.v, r.vy, r.vx))
  if (!r.air) {
    // Interpolate first contact between successive integration samples.
    r.s -= r.v * t * (1 - before / (before + profile(r.s, r.hill) - r.y || 1))
    r.cm = Math.round((r.s - EDGE) * METRE * 100)
    r.y = profile(r.s, r.hill)
    const incline = atan(grade(r.s, r.hill))
    r.impact = r.v * sin(incline) - r.vy * cos(incline)
    r.error = r.pitch - incline
    r.shock = clamp(r.impact / (7 * V))
    r.hard = 0
    r.sink = 0.021 + 0.037 * clamp(r.impact / (12 * V))
    r.throwL = r.throwR = r.sink * 0.56
    r.load = 3
    if (r.error > 0.245) r.reason = 'For høy skitupp'
    else if (r.error < -0.245) r.reason = 'Skituppen gravde seg ned'
    else if (r.impact > 15.25 * V) r.reason = 'For hard landing'
    r.status = r.reason ? 'crash' : 'finished'
    if (!r.reason) {
      r.pitch = incline
      r.vy = r.v * grade(r.s, r.hill)
    }
  }
}
export const jumpField = {
  jump: true,
  height: hill,
  ice: (x, s) => (s < EDGE && Math.abs(x) < 0.68 ? 0.68 : 0),
  powder: (x, s) => clamp((Math.abs(x) - 8) / 11),
  width: () => 14,
  center: () => 0,
  obstacles: [],
  slope: (x, s) => [
    (hill(x + 0.05, s) - hill(x - 0.05, s)) * 10,
    (hill(x, s + 0.05) - hill(x, s - 0.05)) * 10,
  ],
}
// Toy competition: 5 points at the table, 5 for flight and 10 for landing.
// Round parts individually, so displayed half-points always add up.
export function styleMarks(r) {
  if (r.status !== 'finished') return null
  const half = (n) => Math.round(2 * n) / 2
  const takeoff = half(5 * clamp(r.quality))
  const flight = half(5 * clamp(1 - r.trimLoss / Math.max(1, r.airSteps)))
  const alignment = clamp((abs(r.error) - 0.04) / 0.205)
  const impact = clamp((r.impact - 4 * V) / (11.25 * V))
  const landing = half(10 - 6 * alignment - 4 * impact)
  return { takeoff, flight, landing, total: takeoff + flight + landing }
}
