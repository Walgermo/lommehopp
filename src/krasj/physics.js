// Shared by play, replay and score verification. Only input edges and these
// fixed steps can change a score. Model fragments and camera time never do.
import { LENGTH, OBJECTS, RAMPS, height, slope, crossSlope, bounds, creek, routeX } from './layout.js'
import { skimBank } from './islands.js'
import { targets, markApproach, markFinale, finaleEnd, missedFinale } from './precision.js'

export const HZ = 120
export const DT = 1 / HZ
const minSpeed = 11
const chainTicks = Math.round(HZ * 1.4)
const turn = Math.PI * 2
export const MAX_TICKS = Math.ceil((LENGTH / minSpeed + 1) * HZ)
const { abs, atan, min, max, round, sign, hypot } = Math
const limit = (x, a, b) => max(a, min(x, b))

// Ski contact, particles and contact shadows all use the same curved lip.
function wedge(s, x) {
  for (const r of RAMPS) {
    if (s >= r.s && s <= r.s + r.d && abs(x - r.x) <= r.w * 0.5) return r
  }
}
export function groundHeight(s, x) {
  const ramp = wedge(s, x)
  return height(s, x) + (ramp ? ramp.h * ((s - ramp.s) / ramp.d) ** 2 : 0)
}
export function groundSlope(s, x) {
  const ramp = wedge(s, x)
  return slope(s, x) + (ramp ? (2 * ramp.h * (s - ramp.s)) / (ramp.d * ramp.d) : 0)
}

// Precompute reachable targets. A door can itself be a target and relay
// the impulse, but a flying object cannot skip over an unbroken window.
const near = OBJECTS.map((a) =>
  OBJECTS.filter(
    (b) =>
      a !== b &&
      b.kind !== 'bell' &&
      !(b.zone === 'pier' && b.kind === 'sled') &&
      b.s >= a.s - 1.5 &&
      b.s - a.s <= 17 &&
      abs(a.x - b.x) <= 12,
  ),
)
const panes = OBJECTS.filter((o) => o.kind === 'glass')
function obstructed(r, a, b) {
  if (a.house === b.house) return false
  for (const glass of panes) {
    if (glass.s <= a.s || glass.s >= b.s || r.broken[glass.id]) continue
    const x = a.x + ((b.x - a.x) * (glass.s - a.s)) / (b.s - a.s)
    if (abs(glass.x - x) <= glass.w * 0.5) return true
  }
  return false
}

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
    y: height(0, 0),
    v,
    vx: 0,
    vy: v * slope(0, 0),
    air: 0,
    pitch: atan(slope(0, 0)),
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
    precision: 0,
    precisionMarks: [],
    markTick: -HZ,
    multiplier: 1,
    chain: 0,
    expires: 0,
    hits: 0,
    secondary: 0,
    score: 0,
    events: [],
    route: ['', '', ''],
    reaction: 'hit',
    side: 1,
    brakeTicks: 0,
    banked: false,
    switched: false,
    lastSetup: -HZ,
    setups: 0,
    direct: 0,
    broken: new Array(OBJECTS.length).fill(false),
    pending: [],
    lastMask: 0,
    done: false,
  }
}

// Keep the root ID on every generation so the HUD can total up a chain.
// Carried motion favours longer, straighter paths than shattered timber.
// A glancing blow pushes the target away from the point of contact.
function carom(r, source, e, depth, offset) {
  if (depth >= 3) return
  const carrying = ['sled', 'cart', 'log', 'barrel', 'support'].includes(source.kind)
  const shatter = source.kind === 'tower' || source.kind === 'bell'
  const count =
    depth || e.reaction === 'graze'
      ? 1
      : shatter
        ? 3
        : e.charged || carrying || source.kind === 'table'
          ? 2
          : 1
  // On the inside bank, cutting speed gives the ski purchase to sweep
  // a wider fan of flying fish and to recharge for a kick out of the turn.
  const banked = e.bonus === 'brake'
  const power = banked ? max(26, e.v) : hypot(e.v, e.vx) * (e.charged ? 1.25 : 1)
  const range = min(17, 2 + power * (carrying ? 0.54 : 0.36) - depth)
  const aim = (e.vx / e.v) * 0.65 - offset * (carrying ? 0.42 : 0.92)
  const candidates = []
  for (const b of near[source.id]) {
    if (r.broken[b.id]) continue
    const dx = b.x - source.x
    const ds = b.s - source.s
    const d = hypot(dx, ds)
    if (d < 0.01 || d > range || obstructed(r, source, b)) continue
    const miss = abs(dx - aim * ds)
    // An indoor cart smashing through a pane spreads loose framing
    // across the width of the doorway as it exits.
    const cartExit = source.kind === 'glass' && OBJECTS[e.root].house && OBJECTS[e.root].kind === 'cart'
    const cone = cartExit ? 0.64 : banked ? 0.52 : carrying ? 0.16 : shatter ? 0.54 : 0.25
    const forward = ds > 0.7 && miss < b.w * 0.5 + 0.42 + ds * cone
    const side =
      abs(dx) > 0.2 &&
      abs(ds) < 2.25 &&
      abs(dx) < range * 0.64 &&
      (shatter || e.charged || (abs(offset) > 0.33 && dx * offset < 0))
    if (!forward && !side) continue
    const speed = limit((carrying ? 1.36 : 1.08) * power - depth * 2, 9, 39)
    const tick = r.tick + max(9, round((d * HZ) / speed))
    if (r.pending.some((hit) => hit.id === b.id && hit.tick <= tick)) continue
    candidates.push({
      id: b.id,
      tick,
      rank: d + miss * 0.64,
      vx: (dx * speed) / d,
      v: max(7, (ds * speed) / d),
      depth: depth + 1,
      root: e.root,
    })
  }
  candidates.sort((a, b) => a.rank - b.rank || a.id - b.id)
  for (let i = 0; i < min(count, candidates.length); i++) {
    const hit = candidates[i]
    r.pending.push(hit)
    e.launches.push({ id: hit.id, tick: hit.tick })
  }
}

function reaction(o, charged, offset) {
  if (charged) return 'kick'
  if (abs(offset) > 0.61) return 'graze'
  if (['snowman', 'cake', 'fish'].includes(o.kind)) return 'slide'
  if (['table', 'rack', 'log', 'sled', 'cart', 'bell'].includes(o.kind)) return 'snag'
  return 'hit'
}

// Score the cause just once. A curved road cannot earn a lane switch by
// itself; the skier has to commit to opposite sides of two separate forks.
const payouts = { route: 290, brake: 650, setup: 120, '': 0 }
function bonusFor(r, o, charged) {
  const [opening, lower] = r.route
  if (!r.banked && o.zone === 'creek' && o.s >= 100 && o.s <= 121 && r.brakeTicks >= 18) {
    r.banked = true
    r.kick = 1
    return 'brake'
  }
  if (
    !r.switched &&
    lower === o.zone &&
    ((opening === 'creek' && lower === 'hotel') || (opening === 'cafe' && lower === 'mill'))
  ) {
    r.switched = true
    return 'route'
  }
  if (
    r.tick - r.lastSetup > HZ * 0.55 &&
    ((r.direct && charged) || (o.kind === 'glass' && o.zone === 'cafe' && r.air > 0.8))
  )
    return 'setup'
  return ''
}

function strike(r, o, v, vx, depth = 0, root = o.id) {
  r.broken[o.id] = true
  const secondary = depth > 0
  const charged = !secondary && r.tick - r.kickAt < HZ * 0.55
  const offset = secondary ? 0 : (r.x - o.x) / (o.w / 2 + 0.37)
  if (!secondary) markFinale(r, o, offset)
  const bonus = secondary ? '' : bonusFor(r, o, charged)
  if (bonus) {
    r.lastSetup = r.tick
    r.setups++
  }
  r.combo++
  r.hits++
  if (secondary) r.secondary++
  else r.direct++
  r.bestCombo = max(r.bestCombo, r.combo)
  r.multiplier = min(2 + min(2, r.setups), 1 + Math.floor((r.combo - 1) / 2) * 0.5)
  r.expires = r.tick + chainTicks
  r.kick = min(1, r.kick + (secondary ? 0.06 : 0.27))
  const force = limit((v * v + vx * vx) / 400, 0.5, 2)
  const switchBonus = round(r.multiplier * payouts[bonus])
  const points =
    round(o.points * r.multiplier * (secondary ? 0.52 : charged ? 1.5 : 1) * (0.8 + force * 0.2)) +
    switchBonus
  r.score += points
  const event = {
    id: o.id,
    kind: o.kind,
    zone: o.zone,
    root,
    tick: r.tick,
    points,
    combo: r.combo,
    multiplier: r.multiplier,
    secondary,
    charged,
    bonus,
    switchBonus,
    x: o.x,
    s: o.s,
    y: o.base,
    vx,
    v,
    launches: [],
    reaction: reaction(o, charged, offset),
    side: sign(offset || vx) || 1,
  }
  r.events.push(event)
  carom(r, o, event, depth, offset)
  if (secondary) return
  r.reaction = event.reaction
  r.side = event.side
  r.impactAt = r.tick
  const snag = event.reaction === 'snag'
  const glass = o.kind === 'glass'
  r.shock = max(
    r.shock,
    min(1, (snag || charged ? 1 : glass || event.reaction === 'graze' ? 0.42 : 0.68) * (0.65 + force * 0.35)),
  )
  r.v = max(minSpeed, r.v - (charged ? 0.2 : snag ? 2.6 : glass ? 0.55 : 1.25))
  if (glass) {
    r.vy = min(r.vy, 1.5)
  } else {
    r.vx += offset * (snag ? 3 : 1.9)
    if (snag && r.spin >= r.spinTo) {
      r.spinTo += turn
      r.spinRate = min(17, 8 + 0.28 * v)
    }
    if (r.air < 0.05 && (snag || charged || event.reaction === 'hit')) {
      r.vy = r.v * groundSlope(r.s, r.x) + r.vx * crossSlope(r.s, r.x) + (snag ? 4.7 : 2.8)
      r.air += 0.01
      r.y += 0.01
    }
  }
}

export function kickWindow(r) {
  return r.tumbling || r.air > 0.02 || r.tick - r.impactAt <= 36
}

function move(r, mask) {
  const steer = ((mask >> 3) & 1) - ((mask >> 2) & 1)
  const tuck = (mask & 1) - ((mask >> 1) & 1)
  const press = mask & 16 && !(r.lastMask & 16)
  r.lastMask = mask
  r.brakeTicks = tuck < 0 ? r.brakeTicks + 1 : 0
  const grade = groundSlope(r.s, r.x)
  const bank = crossSlope(r.s, r.x)
  if (press && kickWindow(r)) {
    if (r.kick >= 1) {
      r.kick = 0
      r.kickAt = r.tick
      r.v = min(32, r.v + 7)
      r.vx += steer * 3.8
      r.vy = max(r.vy, grade * r.v + bank * r.vx + (r.air < 1 ? 4.6 : 0))
      if (r.combo) r.expires = r.tick + chainTicks
    }
  } else if (press) {
    r.jumpAt = r.tick
    r.vy = max(r.vy, grade * r.v + bank * r.vx) + 7
  }

  const ice = creek(r.s, r.x)
  const rough =
    (r.s > 72 && r.s < 148) || (r.s > 222 && r.s < 270)
      ? limit((abs(r.x - routeX(r.s, r.x < 0 ? -1 : 1)) - 5.5) / 4, 0, 1)
      : 0
  const cruise = 19 - 7 * grade + 5 * tuck - abs(r.vx) * 0.085 + ice * 1.8 - rough * 6
  r.v = limit(r.v + (cruise - r.v) * (r.air ? 0.65 : 1.35) * DT, minSpeed, 32)
  r.lean += (steer - r.lean) * DT * 11
  // Edges bite harder under braking on ice. At full tuck a tight bank
  // pushes the skier wide and needs a much earlier turn.
  const grip = tuck < 0 ? 11 : 8.7 - ice * 4
  const target = steer * min(14, r.v * 0.56 + 2.3)
  r.vx += ((target - r.vx) * (r.air ? 5.6 : grip) - (r.air ? 0 : bank * 16)) * DT
  const beforeX = r.x
  r.x += r.vx * DT
  r.s = min(LENGTH, r.s + r.v * DT)
  const { left, right } = bounds(r.s)
  if (r.x < left + 0.55 || r.x > right - 0.55) {
    r.x = limit(r.x, left + 0.55, right - 0.55)
    r.vx = 0
  }
  skimBank(r, beforeX)
  const ramp = wedge(r.s, r.x)
  if (ramp && abs(beforeX - ramp.x) > ramp.w / 2 && r.y + 0.05 < groundHeight(r.s, r.x)) {
    r.x = ramp.x + sign(beforeX - ramp.x) * (ramp.w * 0.5 + 0.001)
    r.vx = 0
  }
  const ground = groundHeight(r.s, r.x)
  r.vy -= 25 * DT
  r.y += r.vy * DT
  if (r.y <= ground) {
    const tangent = groundSlope(r.s, r.x) * r.v + crossSlope(r.s, r.x) * r.vx
    if (r.air > 0.05) r.shock = max(r.shock, limit((tangent - r.vy) / 17, 0, 0.7))
    r.y = ground
    r.vy = tangent
  }
  r.air = r.y - ground
  r.pitch += (atan(r.vy / r.v) - r.pitch) * 11 * DT
  r.yaw = atan(r.vx / r.v)
  r.roll += (r.lean * 0.32 + (r.air ? 0 : atan(bank)) - r.roll) * 9 * DT
}

export function step(r, mask) {
  if (r.done) return
  r.tick++
  r.shock *= 0.91
  if (r.tick >= r.expires) {
    r.combo = r.direct = r.setups = 0
    r.multiplier = 1
  }
  const before = r.s
  const beforeX = r.x
  move(r, mask)
  if (before < targets[0].s && r.s >= targets[0].s) {
    r.route[0] = r.x < -5 ? 'creek' : r.x > 9 ? 'cafe' : ''
    markApproach(r, targets[0], before, beforeX)
  }
  if (before < targets[1].s && r.s >= targets[1].s) {
    r.route[1] = r.x < -7 ? 'mill' : r.x > 7 ? 'hotel' : ''
    markApproach(r, targets[1], before, beforeX)
  }
  if (before <= finaleEnd && r.s > finaleEnd) missedFinale(r)
  if (before < 340 && r.s >= 340) r.route[2] = r.x < -4 ? 'bell' : r.x > 4 ? 'pier' : ''
  // Even at maximum kick a step travels <0.27 m. Direct contacts win
  // ties with flying debris and each target can pay out only once.
  for (const o of strips[Math.floor(r.s / span)]) {
    if (abs(o.s - r.s) > 0.56 + o.d / 2 || r.broken[o.id]) continue
    if (abs(o.x - r.x) > o.w / 2 + 0.37 || r.y > o.base + o.h || r.y + 1.5 < o.base) continue
    strike(r, o, r.v, r.vx)
  }
  for (let i = r.pending.length - 1; i >= 0; i--) {
    const hit = r.pending[i]
    if (r.tick < hit.tick) continue
    r.pending.splice(i, 1)
    if (!r.broken[hit.id]) strike(r, OBJECTS[hit.id], hit.v, hit.vx, hit.depth, hit.root)
  }
  r.spin = min(r.spinTo, r.spin + min(r.spinRate, 2 + (r.spinTo - r.spin) * 8) * DT)
  r.tumbling = r.spin < r.spinTo
  r.chain = max(0, (r.expires - r.tick) / chainTicks)
  r.done = r.s >= LENGTH
  if (r.done) r.pending.length = 0
  r.phase = r.done ? 'finish' : r.tumbling ? 'tumble' : r.air ? 'air' : 'ski'
}
