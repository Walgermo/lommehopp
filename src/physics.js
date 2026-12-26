import { pushBySnow } from './sluff.js'
import { freerideCandidates, plateContact, rideRock } from './contact.js'
// One simulation unit = 8 cm. Froude similarity maps the rigid-body model
// to SI without changing gravity: g_SI = g * METRE / SECOND^2.
// s increases downhill, world z = -s. Shared by client and ranking server.
export const METRE = 0.08,
  SECOND = Math.sqrt(METRE),
  KPH = (3.6 * METRE) / SECOND
export const LENGTH = 420,
  HZ = 120,
  DT = 1 / HZ
const { sin, cos, hypot, exp, abs, min, max } = Math
export const clamp = (a, lo = 0, hi = 1) => min(hi, max(lo, a))
/** ~100 ms of hop forgiveness at 120 Hz. Replay stays deterministic from the same inputs. */
export const HOP_COYOTE_TICKS = 12
export const HOP_BUFFER_TICKS = 12
const gauss = (a) => exp(-a * a)
const smooth = (a) => ((a = clamp(a)), a * a * (3 - 2 * a))
export const center = (s) => 5.4 * sin(s * 0.03) * smooth(s / 50) + 2.1 * sin(0.053 * s) * smooth(s / 100)
// The shoulders open out into two bowls, interrupted by a wooded saddle.
export const exposure = (s) =>
  Math.min(1, 0.97 * gauss((s - 97) / 56) + gauss((s - 256) / 58) + 0.55 * gauss((s - 359) / 27))
export const width = (s) => 13.8 + 14.5 * exposure(s) + 2.3 * sin(0.046 * s)

export const gate = center(LENGTH)
export const iceSpots = [
  [-5.5, 29, 2.3, 16],
  [-5, 49, 4, 16],
  [5, 111, 5, 12],
  [-5, 196, 5, 22],
  [4, 265, 5, 17],
  [4.5, 207, 2.5, 29],
  [-4.8, 355, 2.4, 29],
  [-4, 350, 5, 22],
]
export function ice(x, s) {
  let a = 0
  for (const [cx, cs, w, l] of iceSpots)
    if (abs(s - cs) < 2 * l) a += gauss((x - cx) / w) * gauss((s - cs) / l)
  return smooth((a - 0.18) * 2.3)
}
export function powder(x, s) {
  const u = abs(x - center(s))
  const verge = smooth((u - width(s) + 5) / 6)
  const lee =
    0.92 * gauss((x + 2.6) / 2.48) * gauss((s - 165) / 40) +
    0.72 * gauss((x + 1) / 2.38) * gauss((s - 307) / 33) +
    0.79 * gauss((x - 8.45) / 2.55) * gauss((s - 69) / 38) +
    0.58 * gauss((x + 6.25) / 2.7) * gauss((s - 74) / 19) +
    0.51 * gauss((x - 8 + 0.24 * (s - 93)) / 5) * gauss((s - 93) / 26) +
    0.52 * gauss((x + 6 - 0.16 * (s - 151)) / 5) * gauss((s - 151) / 17) +
    0.54 * gauss((x - 6 - 0.18 * (s - 233)) / 7) * gauss((s - 233) / 32) +
    0.43 * gauss((x + 3 + 0.33 * (s - 315)) / 6) * gauss((s - 315) / 17)
  return clamp(verge + (0.22 + 0.15 * sin(0.48 * x + 0.23 * s)) * smooth((u - 6) / 6) + lee)
}
export function height(x, s) {
  const u = x - center(s),
    a = abs(u),
    b = max(0, a - width(s) + 4)
  const grade =
    -10.8 * Math.tanh(s / 18) - 0.36 * s + 3.05 * sin(s * 0.064) + 1.2 * sin(s * 0.118) * smooth(s / 32)
  const rolling =
    smooth(s / 24) *
    (0.85 * sin(0.12 * x + 0.049 * s) + 0.48 * cos(0.28 * x - 0.085 * s) + 0.44 * sin(0.31 * x + 0.054 * s))
  const jump =
    2.75 * gauss((s - 85) / 6.7) * gauss((x + 1) / 9) +
    2.5 * gauss((s - 243) / 8) * gauss((x - 2) / 9) +
    0.8 * gauss((s - 322) / 9) * gauss((x + 5) / 6)
  const bank = min(7, b * b * 0.042) + min(1.2, 0.0035 * u * u) * smooth(s / 32)
  const wild =
    smooth((a - 9) / 26) *
    (2 * sin(0.31 * x + 0.17 * s) + 3 * sin(0.18 * x - 0.09 * s) + 0.7 * sin(0.85 * x + 0.26 * s))
  const drifts =
    0.22 * sin(0.77 * x + 0.32 * s) * sin(0.53 * s - 0.29 * x) * smooth((a - 5) / 7) +
    0.54 * gauss((x - 3) / 3) * gauss((s - 14) / 5)
  const ribs =
    1.9 * gauss((x + 13 + 0.24 * (s - 67)) / 5) * gauss((s - 67) / 12) +
    2.1 * gauss((x - 15 - 0.17 * (s - 118)) / 6) * gauss((s - 118) / 13) +
    2.8 * gauss((x + 12 - 0.18 * (s - 222)) / 5) * gauss((s - 222) / 10) +
    1.8 * gauss((x - 16 + 0.19 * (s - 277)) / 6) * gauss((s - 277) / 9) +
    1.62 * gauss((x + 9 - 0.27 * (s - 347)) / 4) * gauss((s - 347) / 8)
  // A wind-loaded spine splits the start into a hard, sunken left
  // chute and a short convex shoulder above the rocks on the right.
  const fork =
    smooth(s / 12) *
    (1.74 * gauss((s - 25) / 12) * gauss((x - 3.8) / 2.7) -
      1.02 * gauss((s - 32) / 18) * gauss((x + 5.5) / 3.4) +
      1.03 * gauss((s - 53) / 8) * gauss((x + 6) / 4.8))
  const spine =
    1.78 * gauss((s - 137) / 11) * gauss((x + 3.9) / 4) +
    2.2 * gauss((s - 185) / 7) * gauss((x - 5) / 4.8) -
    1.9 * gauss((s - 218) / 19) * gauss((x + 3) / 4.5) +
    1.2 * gauss((s - 304) / 12) * gauss((x - 4) / 4) +
    1.23 * gauss((s - 369) / 9) * gauss((x + 2.8) / 4.9)
  const banks =
    1.14 * gauss((s - 272) / 16) * gauss((x + 5.3) / 2.6) +
    1.54 * gauss((s - 329) / 14) * gauss((x - 3.65) / 2.9) -
    0.98 * gauss((s - 363) / 18) * gauss((x + 5.7) / 3.1)
  return grade + rolling + jump + bank + wild + drifts + ribs + fork + spine + banks
}
export function slope(x, s) {
  const e = 0.05
  return [(height(x + e, s) - height(x - e, s)) / (2 * e), (height(x, s + e) - height(x, s - e)) / (2 * e)]
}
// Obstacle geometry and collision use the same centres. The outer forest is beyond the boundary.
export const obstacles = [
  [-6.94, 54, 'pine', 0.51, 7.4],
  [-3.52, 162, 'rock', 0.94, 1.26],
  [8.43, 192, 'pine', 0.48, 6.7],
  [3.65, 211, 'rock', 1.28, 1.86],
  [-3.92, 317, 'pine', 0.45, 7.6],
  [-2.2, 397, 'rock', 1.12, 1.4],
  [6.15, 24, 'pine', 0.4, 5.4],
  [10.65, 27, 'pine', 0.5, 8.4],
  [4.3, 27, 'rock', 1, 1.05],
  [-7.4, 30, 'pine', 0.48, 6.6],
  [10.6, 42, 'rock', 1.15, 2.4],
  [11.8, 46, 'pine', 0.55, 8],
  [2.9, 63, 'pine', 0.48, 6.5],
  [-10.4, 75, 'rock', 1.46, 1.7],
  [12, 91, 'pine', 0.53, 7],
  [-4.12, 122, 'pine', 0.46, 7],
  [-6.1, 123, 'rock', 1.35, 1.7],
  [1.75, 144, 'rock', 1.55, 2.0],
  [-11, 153, 'pine', 0.5, 6],
  [1.61, 170, 'rock', 1.22, 1.8],
  [3, 172, 'pine', 0.51, 7],
  [-10, 207, 'rock', 2, 2.3],
  [4.1, 220, 'pine', 0.49, 6.6],
  [-6.5, 234, 'pine', 0.46, 7],
  [8.2, 279, 'pine', 0.5, 7],
  [9.5, 280, 'rock', 1.4, 2],
  [-4.92, 293, 'rock', 1.65, 1.85],
  [2.6, 314, 'pine', 0.47, 6.6],
  [-9, 336, 'pine', 0.47, 6],
  [2.25, 351, 'rock', 1.65, 1.8],
  [-6.5, 375, 'pine', 0.5, 7],
  [5.8, 392, 'pine', 0.42, 6.3],
  [-13, 39, 'pine', 0.39, 5],
  [-15, 42, 'pine', 0.42, 7.2],
  [-11.5, 42, 'rock', 0.88, 1.12],
  [-17, 64, 'rock', 2.15, 2.3],
  [14, 58, 'pine', 0.4, 4],
  [15, 61, 'pine', 0.44, 6],
  [14, 117, 'rock', 2.8, 3.21],
  [16, 121, 'pine', 0.54, 7.3],
  [-12, 149, 'pine', 0.42, 5.7],
  [-10, 155, 'rock', 0.81, 0.85],
  [-9, 160, 'pine', 0.33, 4],
  [11.7, 177, 'pine', 0.51, 7],
  [3.95, 174, 'pine', 0.4, 4.9],
  [11.7, 180, 'rock', 1.46, 1.8],
  [-14, 214, 'pine', 0.57, 8.6],
  [-15, 219, 'rock', 2, 2.8],
  [-17, 222, 'rock', 1.15, 1.29],
  [16, 249, 'pine', 0.42, 5.75],
  [14.8, 251, 'pine', 0.37, 4.2],
  [-12, 287, 'rock', 1.72, 2.2],
  [-14, 288, 'pine', 0.4, 5.5],
  [9, 314, 'pine', 0.36, 5.4],
  [11, 316, 'rock', 1.86, 1.7],
  [13, 321, 'pine', 0.51, 7],
  [-13, 346, 'rock', 1.65, 1.82],
  [11.2, 361, 'pine', 0.33, 4.1],
  [10, 364, 'pine', 0.53, 7.7],
]
// Accessible shoots on the inner trees. Endpoints shared by rendering,
// collision detection, falling snow, replays and server verification.
export const shoots = makeShoots(obstacles, height)
export function makeShoots(obstacles, height, all = false) {
  return obstacles
    .filter(([x, s, k]) => k === 'pine' && (all || Math.abs(x) < 12.5))
    .map(([x, s, , radius], id) => {
      const side = x < 0 ? 1 : -1
      const length =
        { 24: 1.86, 30: 2.25, 54: 2.88, 122: 2.15, 314: 3.12, 317: 2.94, 392: 1.72 }[s] ??
        1.46 + 0.66 * (0.5 + 0.5 * cos(id * 7.3))
      const tx = x + side * length
      const y = height(x, s) + (s === 54 ? 1.55 : 1.14) + 0.22 * sin(2.36 * id)
      const ty = height(tx, s) + (s === 54 ? 1.15 : 0.73) + 0.16 * cos(id * 4.1)
      return { x, s, side, y, ty, length, id, root: radius * 0.77, strength: 9.4 + 4.6 * cos(id * 3.7) }
    })
}
export function brush(r, prev, branches = shoots) {
  for (const b of branches) {
    if (b.s < prev + 0.4 || b.s >= r.s + 0.4) continue
    const u = ((r.x + 0.34 * r.lean - b.x) * b.side - b.root) / (b.length - b.root)
    const reach = clamp(1 - ((u - 1) * (b.length - b.root)) / 0.28)
    if (u < 0 || !reach) continue
    const y = b.y + (b.ty - b.y) * clamp(u)
    const contact = reach * clamp((r.y + 1.58 - y) / 0.36) * clamp((y - r.y + 0.14) / 0.34)
    if (!contact) continue
    const speed = hypot(r.v, r.vy, r.vx)
    const load = contact * speed * (0.42 + 0.83 * clamp(u))
    const broken = load > b.strength
    // Limit the work done before fracture. The impulse opposes motion,
    // and does not turn a brush with a twig into a trunk collision.
    const loss = min(0.065, contact * (broken ? 0.029 : 0.013) * (1.3 - 0.55 * clamp(u)))
    r.v *= 1 - loss
    r.vx *= 1 - loss
    r.vy *= 1 - loss
    const event = { branch: b, id: b.id, tick: r.tick, broken, force: clamp(load / 18), side: -b.side, speed }
    r.brushes = [...r.brushes, event]
  }
}

// Six support samples fit the running surface. A convex crest carries
// the centre while a hollow can load both ends with the middle clear.
// The raised shovel and tail beyond the running length are excluded.
export function skiBase(x, s, yaw, pitch, surface = height) {
  const a = sin(yaw),
    b = cos(yaw),
    reach = 0.79 * max(0.48, cos(pitch))
  const h = []
  for (let k = 1; k >= -1; k--)
    for (let side = -1; side <= 1; side += 2)
      h.push(surface(x + a * k * reach + side * 0.134 * b, s + b * k * reach - side * 0.134 * a))
  const tip = (h[0] + h[1]) * 0.5,
    mid = (h[2] + h[3]) * 0.5,
    heel = (h[4] + h[5]) * 0.5
  const along = (tip - heel) / 2,
    across = (h[1] - h[0] + 2 * (h[3] - h[2]) + h[5] - h[4]) / 8
  const base = max(mid, (tip + heel) * 0.5)
  const hx = (a * along) / reach + (b * across) / 0.134,
    hs = (b * along) / reach - (a * across) / 0.134
  for (let i = 0; i < 6; i++) h[i] = base + (1 - (i >> 1)) * along + (i % 2 ? across : -across) - h[i]
  return { base, hx, hs, gaps: h }
}
export function controls(lean, trim = 0, hop = false) {
  return lean + trim * 4 + (hop ? 16 : 0)
}

export function createRun(start = 0, terrain = course) {
  const { height, slope } = terrain
  const x = Math.round(clamp(start, -9, 9) * 100) / 100
  return {
    x,
    s: 0,
    y: height(x, 0) + 0.48,
    vx: 0,
    v: 0,
    vy: 0,
    tick: 0,
    ms: 0,
    stalled: 0,
    status: 'running',
    brushes: [],
    air: 0.48,
    sink: 0,
    load: 0,
    resistance: 0,
    throwL: 0,
    throwR: 0,
    bed: null,
    edgeDepth: 0,
    hard: 0,
    deep: 0,
    lean: 0,
    shock: 0,
    top: 0,
    flight: 0,
    longest: 0,
    reason: '',
    yaw: 0,
    pitch: Math.atan(slope(x, 0)[1]),
    roll: 0,
    trim: 0,
    bank: 0,
    trimRate: 0,
    bankRate: 0,
    support: null,
    touchdown: 0,
    groundedTick: -1000,
    hopBuffer: -1000,
    hopLaunch: 0,
  }
}
function skiSupport(r, x, s, height) {
  return skiBase(x, s, r.yaw, r.pitch, height)
}

function tryHop(r) {
  if (!r.support || r.support.unsupported) return false
  if (r.tick - (r.hopTick ?? -200) < 134) return false
  const grounded = r.air === 0
  const coyote =
    !grounded && !r.hopLaunch && r.tick - (r.groundedTick ?? -1000) <= HOP_COYOTE_TICKS
  if (!grounded && !coyote) return false
  const { hx, hs } = r.support
  const impulse = 1.56 / hypot(1, hx, hs)
  r.vx -= hx * impulse
  r.v -= hs * impulse
  r.vy += impulse
  r.hopTick = r.tick
  r.air = 0.003
  r.hopLaunch = 1
  r.hopBuffer = -1000
  return true
}

// A single 120 Hz integration step. Courses supply the running surface.
// Clock conversion, hazards, scoring and finish rules belong to each mode.
export function stepSki(r, terrain, steer, trim, hop) {
  const { height, ice, powder, shoots, support = skiSupport } = terrain
  const t = DT,
    g = 9.81,
    oldS = r.s
  r.tick++
  // A slow crossing can take much longer than the contact sound and spray.
  if (r.rockTap) {
    const [x, s, , radius] = r.rockTap.hit
    if (abs(r.s - s) > radius + 1.6 || abs(r.x - x) > radius + 1.6) r.rockTap = null
  }
  // Short impulse normal to the snow. Coyote covers a late press after leaving
  // support; a press in the air is buffered and fires on the next landing.
  if (hop && !tryHop(r)) r.hopBuffer = r.tick
  r.lean += (steer - r.lean) * 0.062
  const flying = r.air > 0 && r.s > 1
  r.touchdown *= 0.91
  if (flying) {
    // Damped torque from moving the rubber figure relative to the plate.
    // Roll banks the small lift force. Yaw steering still needs an edge.
    r.trimRate += (trim * 3.25 - r.trim * 3.6 - r.trimRate * 3.1) * t
    r.trim = clamp(r.trim + r.trimRate * t, -0.34, 0.34)
    r.bankRate += (-r.lean * 5 - r.bank * 9 - r.bankRate * 4.5) * t
    r.bank = clamp(r.bank + r.bankRate * t, -0.46, 0.46)
    const velocity = hypot(r.v, r.vy),
      alpha = clamp(0.1 + r.trim, -0.21, 0.33)
    const lift = 0.009 * velocity * velocity * alpha * max(0.35, 1 - 1.8 * abs(alpha))
    r.vx -= lift * sin(r.bank) * t
    const impulse = (lift * cos(r.bank) * t) / max(0.1, velocity)
    r.v -= r.vy * impulse
    r.vy += r.v * impulse
  } else {
    r.trim *= 0.78
    r.bank *= 0.76
    r.trimRate = r.bankRate = 0
  }
  r.shock *= 0.91
  const contact = r.support ?? support(r, r.x, r.s, height)
  let { hx, hs } = contact
  let n = hypot(hx, 1, hs)
  const speed = hypot(r.vx, r.v, r.vy)
  // Load factor is the normal reaction relative to body weight.
  const steel = contact.deck?.rail
  const hard = steel ? 0 : ice(r.x, r.s),
    deep = steel ? 0 : powder(r.x, r.s)
  r.hard = hard
  r.deep = deep
  r.load = 0
  // Drafting and terrain shelter never stack.
  const airflow = r.draft ? 0.5 : (terrain.windDrag?.(r) ?? 1)
  const wind = terrain.tailwind ? max(0, 1 - terrain.tailwind / max(1, speed)) : 1
  const drag =
    (0.0033 + (flying ? 0.004 * r.trim * r.trim + 0.001 * r.bank * r.bank : 0)) * speed * airflow * wind * wind
  r.vy -= g * t
  if (r.air === 0) {
    // Project the inward normal impulse (gravity plus curvature) onto the slope.
    const gap = (support(r, r.x + r.vx * t, r.s + r.v * t, height).base - r.y) / t - r.vy
    const impulse = max(0, gap / n)
    r.vx -= (hx * impulse) / n
    r.v -= (hs * impulse) / n
    r.vy += impulse / n
    r.load = impulse / (g * t)
    // Compaction/ploughing resistance rises with penetration, edge and speed.
    // Dense bank snow resists ploughing only under load. It releases as
    // speed falls so a stuck player can still steer back onto the piste.
    const drift = deep && !contact.deck ? (terrain.bankDepth?.(r.x, r.s) ?? 0) : 0
    const plough = r.resistance + drift * 1.34 * smooth(clamp(speed / 13))
    const tilt = abs(r.lean)
    // A flat steel runner slides tangentially. No snow edge to carve into.
    const mu = steel
      ? 0.14
      : 0.042 + 0.14 * deep - 0.027 * hard + 0.032 * (terrain.alpine ? tilt * tilt : tilt) + plough
    const loss = min(1, (mu * impulse) / max(steel ? hypot(r.vx, r.v, r.vy) : speed, 0.05))
    r.vx *= 1 - loss
    r.v *= 1 - loss
    r.vy *= 1 - loss
    if (!steel) {
      // The ski resists side slip. A tilted edge converts some forward momentum to yaw.
      const grip =
        (1 - 0.85 * max(r.snowLoad || 0, r.pressure || 0)) *
        (1 - hard * 0.66) *
        min(1, (impulse / (g * t)) * 1.6)
      const angle =
        (1 + min(0.18, abs(r.edgeDepth) * 6)) *
        clamp(15.6 / max(8, speed), 0, 1.25) *
        r.lean *
        t *
        grip *
        min(1, speed * 0.4)
      const f = r.v,
        lateral = r.vx
      r.v = f * cos(angle) - r.vx * sin(angle)
      r.vx = (r.vx * cos(angle) + f * sin(angle)) * (1 - t * ((1.02 - 0.32 * abs(r.lean)) * grip + 0.26))
      if (impulse > 0) {
        const tangent = hx * r.vx + hs * r.v
        if (terrain.alpine && tilt > 0.01 && tilt < 0.82) {
          // A shallow carved arc redirects momentum tangentially. Limit loss
          // from projection onto the new slope, never add energy or change yaw.
          const before = hypot(f, r.vy, lateral)
          const after = hypot(r.v, r.vx, tangent)
          const keep = smooth(tilt / 0.16) * (1 - smooth((tilt - 0.4) / 0.42))
          const scale = 1 + keep * clamp(before / max(0.1, after) - 1, 0, 0.003)
          r.v *= scale
          r.vx *= scale
        }
        r.vy = hx * r.vx + hs * r.v
      }
    }
  }
  r.vx *= 1 - drag * t
  r.v *= 1 - drag * t
  r.vy *= 1 - drag * t
  // Capture the travelling speed before touchdown can absorb the normal
  // component in the same tick. The UI uses the same SI conversion.
  r.top = max(r.top, speed, hypot(r.vx, r.v, r.vy))
  r.x += r.vx * t
  r.s += r.v * t
  r.y += r.vy * t
  r.support = support(r, r.x, r.s, height)
  // Crossing an air gap can change the normal within one step. Resolve
  // the landing against the ruler plane, not the snow beneath the gap.
  if (r.support.deck?.rail) {
    hx = r.support.hx
    hs = r.support.hs
    n = hypot(hx, 1, hs)
  }
  const floor = r.support.base
  r.air = max(0, r.y - floor)
  if (!r.support.unsupported && r.air < 0.002 && r.vy <= hx * r.vx + hs * r.v + 0.08) {
    const hit = max(0, (hx * r.vx + hs * r.v - r.vy) / n)
    if (hit > 0.45) {
      r.shock = min(1, hit / 6)
      r.load += min(6, hit / (0.09 * g))
    }
    r.vx -= (hx * hit) / n
    r.v -= (hs * hit) / n
    r.vy += hit / n
    if (flying && r.flight > 0.4) {
      const slopeAngle = Math.atan(hs * cos(r.yaw) + hx * sin(r.yaw))
      const pitchError = r.pitch - slopeAngle
      const rollError = r.roll - Math.atan(hx)
      r.touchdown = clamp(1.6 * abs(pitchError) + 1.22 * abs(rollError))
      const loss = clamp(hit * 0.018 + 0.042, 0, 0.19) * r.touchdown * r.touchdown
      r.vx *= 1 - loss
      r.v *= 1 - loss
      r.vy *= 1 - loss
      r.shock = max(r.shock, 0.67 * r.touchdown)
    }
    r.y = floor
    r.air = 0
    r.flight = 0
    r.groundedTick = r.tick
    r.hopLaunch = 0
    if (r.hopBuffer >= 0 && r.tick - r.hopBuffer <= HOP_BUFFER_TICKS) {
      r.hopBuffer = -1000
      tryHop(r)
    }
  } else if (r.s > 1) {
    r.flight += r.s - oldS
    if (!terrain.alpine) r.longest = max(r.longest, r.flight)
  }
  if (r.air === 0) r.groundedTick = r.tick
  else if (r.hopBuffer >= 0 && r.tick - r.hopBuffer > HOP_BUFFER_TICKS) r.hopBuffer = -1000
  brush(r, oldS, shoots)
  snowContact(r, speed, terrain.variedSnow)
  r.yaw += (Math.atan2(r.vx, max(3, r.v)) - r.yaw) * 0.15
  const target =
    r.air > 0.03 && r.s > 1
      ? Math.atan2(r.vy, max(r.v, 3)) + (r.rockTap ? 0 : 0.095) + r.trim
      : Math.atan(hs * cos(r.yaw) + hx * sin(r.yaw))
  if (!r.air && r.support.deck?.rail) r.pitch = target
  else r.pitch += (target - r.pitch) * 0.16
  r.roll += ((r.air > 0.05 ? r.bank : Math.atan(hx) - 0.065 * r.lean) - r.roll) * 0.12
  return speed
}

export function step(r, dir = 0, terrain = course) {
  const { obstacles, width, center, gate, LENGTH } = terrain
  if (r.status !== 'running') return
  const oldFlight = r.flight,
    oldY = r.y,
    oldS = r.s
  const hop = dir >= 11
  if (hop) dir -= 16
  const trim = Math.round(dir / 4)
  const speed = stepSki(r, terrain, dir - trim * 4, trim, hop)
  r.ms = Math.round(r.tick * DT * SECOND * 1000)
  if (terrain.free && !terrain.endless) {
    // Preserve historical challenge scoring.
    for (const [x, s, type, rad, h] of freerideCandidates(obstacles, r.s)) {
      if (abs(s - r.s) < rad + 0.23 && hypot(r.x - x, s - r.s) < rad + 0.22 && r.air < h)
        r.reason = type === 'pine' ? 'Du traff et tre' : 'Du traff en stein'
    }
  } else {
    const hit = plateContact(r, terrain)
    if (hit && !rideRock(r, hit, oldY)) {
      r.contact = hit
      r.reason = hit.hit[2] === 'pine' ? 'Du traff et tre' : 'Du traff en stein'
    }
  }
  if (abs(r.x - center(r.s)) > width(r.s) + 1) r.reason = 'Du satte deg fast i løssnøen'
  r.stalled = r.tick > 240 && speed < 0.32 ? r.stalled + 1 : 0
  if (r.stalled > 215) r.reason = 'Hopperen stoppet i snøen'
  if (!terrain.endless && r.tick >= (terrain.free ? 12000 : 7200)) r.reason = 'Tiden løp ut'
  if (r.s >= LENGTH) {
    if (!terrain.free && abs(r.x - gate) > 10) r.reason = 'Du bommet på målporten'
    else {
      r.status = 'finished'
      r.ms = Math.round(((r.tick - (r.s - LENGTH) / (r.s - oldS)) * SECOND * 1000) / HZ)
    }
  }
  if (!r.reason && r.status === 'running' && (!terrain.free || terrain.endless))
    pushBySnow(r, terrain, oldFlight)
  if (r.reason) r.status = 'crash'
}

// Each half of the base sees three 60 cm cells. The skier moves across
// fresh snow, so carry packed depth from tip to binding to tail, not the
// other way round. Replacing the six values preserves old replay samples.
export function snowContact(r, speed, varied = true) {
  if (r.air > 0 || r.support?.deck) {
    r.bed = null
    r.sink = r.edgeDepth = r.throwL = r.throwR = r.resistance = 0
    return
  }
  const prev = r.bed
  const next = [0, 0, 0, 0, 0, 0]
  const flow = clamp((speed * DT) / 0.6)
  const edge = r.lean,
    impact = r.shock
  const crust = 1 - 0.958 * r.hard
  const powderDepth = 0.029 + 0.092 * r.deep
  const load = (r.load + impact * 2.3) * (1 + 0.36 * abs(edge))
  const compaction = 1 / (1 + 0.015 * speed)
  let work = 0
  for (let i = 0; i < 6; i++) {
    const side = i % 2 === 0 ? -1 : 1
    const station = i >> 1
    const t = 0.6 * (1 - station)
    const x = r.x + sin(r.yaw) * t + side * 0.125,
      s = r.s + cos(r.yaw) * t
    const drift = !varied
      ? 1
      : 1 +
        0.18 * sin(0.58 * s + 0.94 * x) +
        0.14 * sin(0.92 * x - 0.24 * s) * cos(0.48 * s) +
        0.055 * cos(3.7 * s + 2.6 * x)
    const h = powderDepth * drift * crust
    const gap = (r.support?.gaps?.[i] ?? 0) + (1 - station) * 0.79 * r.trim + side * 0.134 * r.bank
    const bearing = clamp(1 - gap / max(0.012, h), 0, 1.85)
    const p = load * bearing * (1 + side * 0.85 * edge) * (station === 1 ? 1.25 : station === 0 ? 0.75 : 0.94)
    const prior = prev ? prev[i] * (1 - flow) + (station ? prev[i - 2] * flow : 0) : 0
    const target = h * (1 - exp(-1.68 * p)) * compaction
    const crush = max(0, target - prior) * (impact > 0.35 ? 0.72 : 0.37)
    next[i] = min(h, prior + crush)
    work += crush
  }
  r.bed = next
  const left = (next[0] + 2 * next[2] + next[4]) * 0.25
  const right = (next[1] + 2 * next[3] + next[5]) * 0.25
  r.edgeDepth = right - left
  r.sink = (left + right) * 0.5
  // Part is densified in place. The rest is ejected over the edges.
  const moving = clamp(0.4 + 0.2 * r.deep + 0.14 * impact + 0.11 * abs(edge) - 0.25 * r.hard)
  const shear = clamp(edge * 0.62 + (r.vx * cos(r.yaw) - r.v * sin(r.yaw)) * 0.07, -0.86, 0.86)
  r.throwL = moving * (left * 0.65 + r.sink * 0.35) * (1 + shear)
  r.throwR = moving * (right * 0.65 + r.sink * 0.35) * (1 - shear)
  // Dissipate energy as the leading edge ploughs and crushes new material.
  r.resistance = r.sink * (0.3 + 0.28 * clamp(speed / 25)) + 0.25 * work + 0.36 * abs(r.edgeDepth)
}

const course = { height, slope, ice, powder, obstacles, width, center, gate, LENGTH, shoots }
