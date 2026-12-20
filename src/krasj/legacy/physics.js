// One shared, fixed-step toy simulation for play, replay and the score verifier.
// Seconds, world y up, s downhill. Keep every collision and point independent
// of draw rate, particle count, camera and graphics tier.
import { LENGTH, WIDTH, OBJECTS, RAMPS, HOUSES, height, slope } from './layout.js'

export const HZ = 120
export const DT = 1 / HZ
const minSpeed = 11
const chainTicks = Math.round(HZ * 1.24)
const turn = Math.PI * 2
export const MAX_TICKS = Math.ceil((LENGTH / minSpeed + 1) * HZ)
const { abs, atan, min, max, round, sign, hypot } = Math
const limit = (x, a, b) => max(a, min(x, b))

// A carom can reach a second prop, which may launch another. Build the
// broad phase once, retaining the authored IDs as the tie-breaker.
const room = OBJECTS.map((o) => HOUSES.find((h) => abs(h.x - o.x) < h.w / 2 && o.s >= h.s && o.s <= h.s + h.d))
const near = OBJECTS.map((a) =>
  OBJECTS.filter((b) => a !== b && abs(a.s - b.s) <= 13 && abs(a.x - b.x) <= 9 && room[a.id] === room[b.id]),
)

// Each strip lists all props that can touch a ski in that part of the
// course, including contacts that straddle a strip boundary.
const span = 8
const strips = Array.from({ length: Math.floor(LENGTH / span) + 1 }, (_, i) =>
  OBJECTS.filter((o) => abs(o.s - (i + 0.5) * span) <= span / 2 + o.d / 2 + 0.56),
)

export function createRun() {
  const v = 14
  return {
    tick: 0,
    phase: 'ski',
    x: 0,
    s: 0,
    y: height(0),
    v,
    vx: 0,
    vy: v * slope(0),
    air: 0,
    pitch: atan(slope(0)),
    lean: 0,
    roll: 0,
    yaw: 0,
    spin: 0,
    shock: 0,
    tumbling: false,
    spinTo: 0,
    spinRate: 0,
    jumpAt: -HZ,
    impactAt: -HZ,
    kickAt: -HZ,
    kick: 1,
    combo: 0,
    bestCombo: 0,
    multiplier: 1,
    chain: 0,
    expires: 0,
    hits: 0,
    secondary: 0,
    score: 0,
    events: [],
    lastDirectX: null,
    broken: new Array(OBJECTS.length).fill(false),
    pending: [],
    lastMask: 0,
    done: false,
  }
}

function tumble(r, speed) {
  // Multiple hits in one cluster accelerate this rotation, rather than
  // queuing several seconds of uncontrolled spins.
  if (r.spinTo - r.spin < 0.45 * turn) r.spinTo += turn
  r.spinRate = max(r.tumbling ? r.spinRate : 0, min(17, 8 + 0.28 * speed))
}

// Send a few pieces along the strike vector. A dense stack can also shed
// sideways into its neighbours. Flight time gives the skier a chance to
// beat a flying fragment to the target and score a direct hit instead.
function carom(r, source, event, depth) {
  if (depth >= 3) return
  const count = source.kind === 'tower' ? 4 : source.kind === 'glass' || depth > 0 ? 1 : 2
  const candidates = []
  for (const other of near[source.id]) {
    if (r.broken[other.id] || other.kind === 'bell') continue
    const dx = other.x - source.x
    const ds = other.s - source.s
    const distance = hypot(dx, ds)
    const cluster = source.group && source.group === other.group
    if (distance < 0.01 || ds < (cluster ? -2 : 1)) continue
    if (distance > (cluster ? 8 : 4 + event.v * 0.26) - depth) continue
    const miss = abs(dx - (ds * event.vx) / event.v)
    if (!cluster && miss > other.w * 0.5 + 0.4 + ds * 0.12) continue
    const speed = (cluster ? 28 : min(event.v * 1.15, 32)) - depth * 2
    const tick = r.tick + max(7, round((distance * HZ) / speed))
    if (r.pending.some((hit) => hit.id === other.id && hit.tick <= tick)) continue
    candidates.push({
      id: other.id,
      tick,
      rank: distance + 0.5 * miss,
      vx: (dx * speed) / distance,
      v: max(8, (ds * speed) / distance),
      depth: depth + 1,
    })
  }
  candidates.sort((a, b) => a.rank - b.rank || a.id - b.id)
  for (let i = 0; i < min(count, candidates.length); i++) {
    const hit = candidates[i]
    r.pending.push(hit)
    event.launches.push({ id: hit.id, tick: hit.tick })
  }
}

function strike(r, o, v, vx, depth) {
  r.broken[o.id] = true
  const secondary = depth > 0
  const charged = !secondary && r.tick - r.kickAt < HZ * 0.55
  r.combo++
  r.hits++
  if (secondary) r.secondary++
  r.bestCombo = max(r.bestCombo, r.combo)
  r.multiplier = min(4, 1 + Math.floor((r.combo - 1) / 2) * 0.25)
  r.expires = r.tick + chainTicks
  r.kick = min(1, r.kick + (secondary ? 0.08 : 0.24))
  const force = limit((v * v + vx * vx) / 400, 0.5, 2)
  const bonus = secondary ? 0.68 : charged ? 1.5 : 1
  // Count a route change only between two deliberate strikes in a live
  // chain. A flying fragment can keep the chain alive but cannot steer.
  const across = secondary || r.lastDirectX == null ? 0 : abs(r.lastDirectX - o.x)
  const switchBonus = across >= 7 ? round(35 * across * r.multiplier) : 0
  const points = round(o.points * r.multiplier * bonus * (0.6 + force * 0.4)) + switchBonus
  r.score += points
  const event = {
    id: o.id,
    tick: r.tick,
    points,
    combo: r.combo,
    multiplier: r.multiplier,
    secondary,
    charged,
    switchBonus,
    x: o.x,
    s: o.s,
    y: o.base,
    vx,
    v,
    launches: [],
  }
  r.events.push(event)
  carom(r, o, event, depth)
  if (secondary) return
  const heavy = o.kind === 'tower' || o.kind === 'bell' || o.kind === 'table' || o.kind === 'rack'
  const glass = o.kind === 'glass'
  r.shock = max(r.shock, min(1, (heavy ? 1 : glass ? 0.48 : 0.72) * (0.65 + force * 0.35)))
  r.impactAt = r.tick
  r.lastDirectX = o.x
  r.v = max(minSpeed, r.v - (charged ? 0.2 : heavy ? 2.8 : glass ? 0.55 : 1.6))
  // Brush off the side of the prop. Keep enough grip to choose the next
  // line even in a crash. Clearing a window leads straight into the room.
  if (glass) {
    // The awning redirects the last bit of rising motion on a lip jump.
    // Stay airborne through the pane without sailing through the ceiling.
    r.vy = min(r.vy, 1.5)
  } else {
    r.vx += limit((r.x - o.x) / o.w, -0.6, 0.6) * (heavy ? 5 : 2)
    if (heavy || charged || o.kind === 'snowman' || abs(vx) > 5) tumble(r, v)
    if (r.air < 0.05) {
      r.vy = r.v * slope(r.s) + (heavy ? 4.7 : 2.7)
      r.air = 0.01
      r.y += 0.01
    }
  }
}

export function kickWindow(r) {
  return r.tumbling || r.air > 0 || r.tick - r.impactAt <= 36
}

function move(r, mask) {
  const steer = ((mask >> 3) & 1) - ((mask >> 2) & 1)
  const tuck = (mask & 1) - ((mask >> 1) & 1)
  const press = mask & 16 && !(r.lastMask & 16)
  r.lastMask = mask
  if (press && kickWindow(r)) {
    if (r.kick >= 1) {
      r.kick = 0
      r.kickAt = r.tick
      r.v = min(32, r.v + 7)
      r.vx += steer * 3.8
      r.vy = max(r.vy, slope(r.s) * r.v + (r.air < 1 ? 4.6 : 0))
      if (r.combo) r.expires = r.tick + chainTicks
      tumble(r, r.v)
    }
  } else if (press) {
    r.jumpAt = r.tick
    r.vy = max(r.vy, slope(r.s) * r.v) + 7
  }
  const grade = slope(r.s)
  const cruise = 19 - 7 * grade + 5 * tuck - abs(r.vx) * 0.085
  r.v += (cruise - r.v) * (r.air ? 0.65 : 1.35) * DT
  r.lean += (steer - r.lean) * DT * 11
  const target = steer * min(14, r.v * 0.56 + 2.3)
  r.vx += (target - r.vx) * DT * (r.air ? 5.6 : 8.7)
  const beforeX = r.x
  r.x += r.vx * DT
  if (abs(r.x) > WIDTH - 0.55) {
    r.x = sign(r.x) * (WIDTH - 0.55)
    r.vx = 0
  }
  r.s = min(LENGTH, r.s + r.v * DT)
  let ground = height(r.s)
  let tangent = slope(r.s)
  for (const ramp of RAMPS) {
    const u = (r.s - ramp.s) / ramp.d
    if (u < 0 || u > 1 || abs(r.x - ramp.x) > ramp.w * 0.5) continue
    const rise = ramp.h * u * u
    // Approach from the side too late to get onto the ramp. Glance off
    // the flank rather than teleporting the ski instantly up to the lip.
    const edge = beforeX - ramp.x
    if (abs(edge) > ramp.w * 0.5 && r.y + 0.05 < ground + rise) {
      r.x = ramp.x + sign(edge) * (ramp.w * 0.5 + 0.001)
      r.vx = 0
      break
    }
    ground += rise
    tangent += (2 * ramp.h * u) / ramp.d
  }
  r.vy -= 25 * DT
  r.y += r.vy * DT
  if (r.y <= ground) {
    if (r.air > 0) r.shock = max(r.shock, limit((tangent * r.v - r.vy) / 17, 0, 0.7))
    r.y = ground
    r.vy = tangent * r.v
  }
  r.air = r.y - ground
  r.pitch += (atan(r.vy / r.v) - r.pitch) * 11 * DT
  r.yaw = atan(r.vx / r.v)
  r.roll += (r.lean * 0.32 - r.roll) * 9 * DT
}

export function step(r, mask) {
  if (r.done) return
  r.tick++
  r.shock *= 0.91
  if (r.tick >= r.expires) {
    r.combo = 0
    r.lastDirectX = null
    r.multiplier = 1
  }
  move(r, mask)
  // A single step is <= 0.27 units at maximum boost, smaller than the
  // skier proxy even against thin panes. Direct contact wins ties.
  for (const o of strips[Math.floor(r.s / span)]) {
    if (abs(o.s - r.s) > 0.56 + o.d / 2 || r.broken[o.id]) continue
    if (abs(o.x - r.x) > o.w / 2 + 0.37 || r.y > o.base + o.h || r.y + 1.5 < o.base) continue
    strike(r, o, r.v, r.vx, 0)
  }
  for (let i = r.pending.length - 1; i >= 0; i--) {
    const hit = r.pending[i]
    if (r.tick < hit.tick) continue
    r.pending.splice(i, 1)
    if (!r.broken[hit.id]) strike(r, OBJECTS[hit.id], hit.v, hit.vx, hit.depth)
  }
  r.spin = min(r.spinTo, r.spin + min(r.spinRate, 2 + (r.spinTo - r.spin) * 8) * DT)
  r.tumbling = r.spin < r.spinTo
  r.chain = max(0, (r.expires - r.tick) / chainTicks)
  r.done = r.s >= LENGTH
  r.phase = r.done ? 'finish' : r.tumbling ? 'tumble' : r.air ? 'air' : 'ski'
}
