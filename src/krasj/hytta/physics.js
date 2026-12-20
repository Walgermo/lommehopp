// Play and replay share this fixed clock. All scored motion, including the
// largest flying piece of each prop, lives here, independent of the renderer.
import { OBJECTS, TABLE, SILL, LINTEL } from './layout.js'

export const HZ = 120
const DT = 1 / HZ
const CHAIN = 1.35 * HZ
const TURN = Math.PI * 2
const { abs, min, max, atan, hypot, sign, round } = Math
const clamp = (x, a, b) => max(a, min(x, b))

// Crosswind drifts and a wind-packed lip. Fade the lateral relief into
// the crest so all lines keep their clearance through the open window.
const grade = -5.96 / 12
export function ground(s, x = 0) {
  if (s >= 14) return max(0, (18 - s) * 0.15)
  // A rounded shoulder hides the window from the start. Blend into
  // the original takeoff grade without an abrupt change in pitch.
  const u = clamp((s - 2.5) / 7.5, 0, 1)
  const profile =
    6 +
    grade * s +
    ((0.28 - grade) * max(0, s - 10) ** 2) / 8 +
    (-0.048 - grade) * s * (1 - u * u * (3 - 2 * u))
  const drift =
    0.108 * Math.sin(0.64 * s - 0.76 * x) +
    0.046 * Math.sin(1.61 * x + 0.49 * s) +
    0.059 * Math.sin(1.37 * s + 0.59 * x)
  const bank = 0.022 * x * x * (0.64 + 0.34 * Math.sin(0.89 * s + x * 0.44))
  const k = clamp((14 - s) / 2.8, 0, 1)
  return profile + (drift + bank) * k * k * (3 - 2 * k)
}

// Sample along the ski rather than responding to every small snow ripple.
function surfaceSpeed(r) {
  const side = (r.vx / r.v) * 0.5
  const reach = min(0.5, 14 - r.s)
  return (r.v * (ground(r.s + reach, r.x + side * reach * 2) - ground(r.s - 0.5, r.x - side))) / (reach + 0.5)
}

export function freshRun() {
  return {
    tick: 0,
    s: 0,
    x: 0,
    y: ground(0),
    v: 5.5,
    vx: 0,
    vy: 5.5 * -0.048,
    pitch: atan(-0.048),
    roll: 0,
    yaw: 0,
    lean: 0,
    spin: 0,
    spinTo: 0,
    tumbling: false,
    air: false,
    shock: 0,
    jumpAt: -HZ,
    jumped: false,
    landAt: -HZ,
    kickAt: -HZ,
    wallAt: -HZ,
    kicks: 3,
    slam: false,
    finishAt: 0,
    done: false,
    score: 0,
    secondary: 0,
    platters: 0,
    combo: 0,
    bestCombo: 0,
    multiplier: 1,
    expires: 0,
    chain: 0,
    events: [],
    broken: new Uint8Array(OBJECTS.length),
    projectiles: [],
    debris: [],
    falling: [],
    trail: [],
    lastMask: 0,
  }
}

// Only test props within the same two-metre strip. Transform the upright
// player capsule or flying sphere into each rotated box's local frame.
const bins = Array.from({ length: 26 }, () => [])
const supported = OBJECTS.map(() => [])
for (const o of OBJECTS) {
  const cos = Math.cos(o.angle)
  const sin = Math.sin(o.angle)
  const box = { o, cos, sin, halfX: (abs(cos) * o.w + abs(sin) * o.d) / 2 }
  const range = (abs(sin) * o.w + abs(cos) * o.d) / 2 + (o.kind === 'ribbe' ? 1.1 : 0.55)
  for (let i = 0; i < bins.length; i++) {
    if (abs(i * 2 + 1 - o.s) <= 1 + range) bins[i].push(box)
  }
  if (o.support >= 0) supported[o.support].push(o)
}

function touches(box, p, low, high, radius) {
  const { o, cos, sin } = box
  const x = p.x - o.x
  const s = p.s - o.s
  const dx = max(0, abs(x * cos + s * sin) - o.w / 2)
  const ds = max(0, abs(s * cos - x * sin) - o.d / 2)
  const dy = max(0, o.y - high, low - o.y - o.h)
  return dx * dx + ds * ds + dy * dy <= radius * radius
}

// Sweeping across one end of a table sprays its contents across the aisle.
// A hit from a projectile transfers less momentum with every generation.
function strike(r, o, p, offset, fall = false) {
  const direct = p === r
  const pane = o.kind === 'window'
  const charged = direct && r.tick - r.kickAt < HZ * 0.55
  const source = direct ? -1 : p.id
  const depth = direct ? 0 : p.depth + 1
  const roast = o.kind === 'ribbe'
  const table = o.kind === 'banquet'
  const big = !roast && max(o.w, o.h, o.d) >= 0.9
  const speed = hypot(p.vx, p.v)
  const power = direct ? min(16, speed + (charged ? 7 : 4.5)) : speed * (fall ? 0.7 : 0.83)
  const push = p.vx / max(1, speed) - offset * 0.86
  const forward = p.v / max(1, speed)
  const scale = power / max(0.5, hypot(push, forward))
  // The trestles buckle outwards. A charged slam launches a plank
  // down the runner instead. The plates fan out towards the chairs.
  const fan = fall && OBJECTS[source].kind === 'banquet'
  const vx = push * scale + (fan ? o.x * 3.2 : 0)
  const v = forward * scale * (table && !charged ? 0.54 : 1)
  const vy = roast
    ? charged
      ? 7.6
      : 5.3
    : charged
      ? 5.6
      : fan
        ? 3.1 + 1.8 * abs(o.x)
        : fall
          ? 3.9
          : direct
            ? 3.3
            : 2.6

  r.broken[o.id] = 1
  if (!direct) r.secondary++
  // Glass pays a flat bonus without advancing the furniture multiplier.
  if (!pane) {
    r.combo++
    r.bestCombo = max(r.bestCombo, r.combo)
    r.expires = r.tick + CHAIN
    r.multiplier = min(4, 1 + Math.floor((r.combo - 1) / 4) * 0.5)
  }
  // A table can start a combo in a single hit. Reward steering away
  // from its easy dishes and tackling the kitchen or games directly.
  const side = o.zone === 'kitchen' || o.zone === 'games'
  const bonus = direct ? (charged ? 1.75 : 1) * (side ? 1.4 : 1) : fall ? 0.46 : 0.74 + min(4, depth) * 0.12
  if (roast) r.platters++
  const sweep = roast && r.platters === TABLE.length
  const points = pane
    ? o.points
    : round(o.points * r.multiplier * bonus * clamp(0.65 + speed * 0.065, 0.85, 1.3)) + (sweep ? 2500 : 0)
  r.score += points
  // The suspension chains reach the rafters. The heavy fragment starts
  // at the bottom of the chandelier or bell.
  const suspended = o.kind === 'chandelier' || o.kind === 'bell'
  const event = {
    tick: r.tick,
    id: o.id,
    source,
    depth,
    fall,
    charged,
    sweep,
    x: pane ? p.x : o.x,
    y: pane ? p.y + (direct ? 0.85 : 0) : o.y + (suspended ? 0.8 : o.h / 2),
    s: o.s,
    vx,
    vy,
    v,
    combo: r.combo,
    points,
  }
  r.events.push(event)
  if (pane) {
    // Shards are cosmetic. They neither shove the rider nor start a chain.
    if (direct) r.shock = max(r.shock, 0.58)
    return
  }
  const radius = clamp((o.w + o.h + o.d) * 0.11, 0.17, 0.5)
  const piece = { ...event, radius, life: HZ * 1.45 }
  r.debris[o.id] = piece
  r.projectiles.push(piece)
  for (const child of supported[o.id]) {
    if (!r.broken[child.id]) {
      // The shock reaches the far end last. A crosswise strike reverses
      // the order on the two sides of the board.
      const travel = table
        ? (child.s - o.s) * sign(v) + o.d / 2 + abs(child.x - offset) * 0.48
        : abs(child.s - o.s)
      r.falling.push({ o: child, source: event, tick: r.tick + 5 + round(6 * travel) })
    }
  }
  if (!direct) return

  r.shock = max(r.shock, charged ? 1 : big ? 0.87 : 0.45)
  if (r.finishAt) return
  if (roast) return
  r.v = max(2.65, r.v * (charged ? 0.96 : big ? 0.76 : 0.93))
  r.vx += offset * (big ? 2.7 : 1)
  if (big && r.y < (table ? o.h : 0.6) && r.vy < 1 && !(charged && r.slam)) {
    r.vy = 4.8
    r.air = true
    if (!r.tumbling) r.spinTo += TURN
  }
}

function scatter(r) {
  // Resolve contact before spawning the next generation. New pieces always
  // get at least one tick of real flight before they can hit something.
  for (let i = r.projectiles.length - 1; i >= 0; i--) {
    const p = r.projectiles[i]
    if (p.tick === r.tick) continue
    const rad = p.radius
    p.tick = r.tick
    const outside = p.s < 18
    p.vy -= 13 * DT
    p.x += p.vx * DT
    p.s += p.v * DT
    p.y += p.vy * DT
    if (abs(p.x) > 10 - rad) {
      p.x = sign(p.x) * (10 - rad)
      p.vx *= -0.74
    }
    // Exterior debris can fly through the window, or rebound off the
    // logs beside it. Keep it on the approach side until it clears the sill.
    if (outside) {
      if (p.v > 0 && p.s >= 18 - rad && (abs(p.x) > 5 - rad || p.y < SILL + rad || p.y > LINTEL - rad)) {
        p.s = 18 - rad
        p.v *= -0.74
      }
    } else if (p.s > 50 - rad || (p.v < 0 && p.s < 18 + rad)) {
      p.s = clamp(p.s, 18 + rad, 50 - rad)
      p.v *= -0.74
    }
    if (p.y < rad) {
      p.y = rad
      p.vy *= -0.47
      p.v *= 0.81
      p.vx *= 0.81
    }
    if (p.y > 7 - rad) {
      p.y = 7 - rad
      p.vy = -abs(p.vy) * 0.48
    }
    p.life--
    const heavy = rad > 0.23
    const momentum = hypot(p.v, p.vx) * (heavy ? 1 : 0.62)
    if (p.depth < 5 && momentum > 2.5) {
      for (const box of bins[Math.floor(p.s / 2)]) {
        const { o } = box
        if (
          r.broken[o.id] ||
          o.support === p.id ||
          OBJECTS[p.id].support === o.id ||
          !touches(box, p, p.y, p.y, rad)
        )
          continue
        // A saucer can shatter another cup. To topple a cabinet or
        // another table takes a solid piece, or a high-speed kick.
        if (momentum < 5 && max(o.w, o.h, o.d) > 1.25) {
          p.life = 0
          break
        }
        strike(r, o, p, (p.x - o.x) / (box.halfX + rad))
        p.life = 0
        break
      }
    }
    if (!p.life) r.projectiles.splice(i, 1)
  }
  for (let i = r.falling.length - 1; i >= 0; i--) {
    const { o, source, tick } = r.falling[i]
    if (tick > r.tick) continue
    r.falling.splice(i, 1)
    if (!r.broken[o.id]) strike(r, o, source, clamp((source.x - o.x) * 2.6, -1, 1), true)
  }
}

function move(r, mask) {
  const steer = ((mask >> 3) & 1) - ((mask >> 2) & 1)
  const tuck = (mask & 1) - ((mask >> 1) & 1)
  const press = mask & 16 && !(r.lastMask & 16)
  r.lastMask = mask
  const outside = r.s < 18
  if (r.finishAt) {
    r.v *= 0.987
    r.vx *= 0.98
  } else {
    const target = outside ? 9.2 + 1.5 * tuck : 4.4 + 1.45 * tuck
    r.v += (target - r.v) * (outside ? 1.6 : 2.45) * DT
    // Briefly release the edges on a side-wall carom. Holding a turn
    // should bank back into the room, not pin the skier to the wall.
    const bank = r.tick - r.wallAt < 0.27 * HZ && steer * r.x >= 0
    const grip = bank ? 0.6 : r.air ? 5.3 : tuck < 0 ? 11 : 8.7
    r.vx += (steer * (outside ? 5.3 : 6.4 - 0.65 * tuck) - r.vx) * grip * DT
    if (press && outside && !r.jumped) {
      r.jumped = true
      r.jumpAt = r.tick
      r.vy = r.s < 14 ? surfaceSpeed(r) + 6.3 : r.vy + 2.6
      r.air = true
    } else if (press && !outside && r.kicks && r.tick - r.kickAt >= HZ * 0.3) {
      r.kicks--
      r.kickAt = r.tick
      r.slam = r.y > 0.55
      r.vy = r.slam ? -10.5 : 8.3
      r.air = true
      r.v = min(9, r.v + 2.3)
      r.vx += steer * 4.2
      if (r.combo) r.expires = r.tick + CHAIN
    }
  }
  const before = r.s
  r.s += r.v * DT
  r.x += r.vx * DT
  r.vy -= 14.5 * DT
  r.y += r.vy * DT
  if (before < 14 && r.s >= 14) {
    // Clear the sill on every line. Jumping on the last two metres carries
    // extra height across the threshold to skim over the first row.
    const timed = r.tick - r.jumpAt < HZ * 0.28
    r.vy = 0.2 * r.v + 29 / r.v + (timed ? 2.6 : 0)
    r.y = max(r.y, 0.6)
    r.air = true
    if (r.jumpAt < 0) r.jumpAt = r.tick
  }
  const floor = ground(r.s, clamp(r.x, -4.32, 4.32))
  if (r.y <= floor || !r.air) {
    if (r.air) {
      r.landAt = r.tick
      r.shock = max(r.shock, clamp(-r.vy / 13, 0, 0.85))
    }
    r.y = floor
    r.vy = r.s < 14 ? surfaceSpeed(r) : 0
    r.air = false
  }
  const edge = r.s < 18.5 ? 4.32 : 9.45
  if (abs(r.x) > edge) {
    r.x = sign(r.x) * edge
    if (edge > 5 && abs(r.vx) > 2.5) {
      r.wallAt = r.tick
      r.vx *= -1.05
      r.vy = max(r.vy, 3.6)
      r.air = true
      r.shock = max(r.shock, 0.55)
    } else r.vx = 0
  }
  // The raised stone hearth projects into the room.
  const wall = abs(r.x) < 2.7 ? 48.1 : 49.3
  if (r.s >= wall && !r.finishAt) {
    r.s = wall
    r.finishAt = r.wallAt = r.tick
    r.v = -r.v * 0.73
    r.vy = 3.3
    r.air = true
    r.spinTo += TURN * 1.25
    r.shock = 1
  }
  r.lean += ((r.finishAt ? 0 : steer) - r.lean) * 11 * DT
}

export function step(r, mask) {
  if (r.done) return
  r.tick++
  r.shock *= 0.92
  if (r.tick >= r.expires) {
    r.combo = 0
    r.multiplier = 1
  }
  move(r, mask)
  const nearby = bins[Math.floor(r.s / 2)]
  // The mono ski projects ahead of the boots. A descending tip can
  // clip the serving platter before the body takes out the trestle.
  if (r.vy <= 0 && r.s >= 18) {
    for (const box of nearby) {
      const { o } = box
      if (o.kind !== 'ribbe' || r.broken[o.id]) continue
      const tip = { x: r.x + r.yaw * 0.92, s: r.s + 0.92 }
      if (touches(box, tip, r.y + 0.12, r.y + 0.48, 0.14)) strike(r, o, r, (tip.x - o.x) / (box.halfX + 0.14))
    }
  }
  for (const box of nearby) {
    const { o } = box
    if (r.broken[o.id]) continue
    if (o.kind === 'window') {
      // Include the ski tip and tail as they pass the open casement.
      if (r.s < o.s - 0.6 || r.s > o.s + 1.2 || abs(r.x - o.x) >= o.w / 2 + 0.24) continue
    } else if (!touches(box, r, r.y + 0.42, r.y + 1.24, 0.45)) continue
    strike(r, o, r, (r.x - o.x) / (box.halfX + 0.45))
  }
  scatter(r)
  r.chain = max(0, (r.expires - r.tick) / CHAIN)
  r.tumbling = r.spin < r.spinTo
  const tilt = r.pitch + r.spin
  r.spin = min(r.spinTo, r.spin + min(12.6, 4 + (r.spinTo - r.spin) * 9) * DT)
  r.pitch = tilt + (atan(r.vy / max(r.v, 4)) - tilt) * 10 * DT - r.spin
  r.yaw = atan(r.vx / max(4, r.v))
  r.roll += (r.lean * 0.31 + Math.sin(r.spin) * 0.47 - r.roll) * 12 * DT
  r.trail.push({ tick: r.tick, x: r.x, y: r.y, s: r.s, vx: r.vx, vy: r.vy, v: r.v, air: r.air })
  if (r.trail.length > HZ / 2) r.trail.shift()
  // Let the last bank shot pay out while the skier settles. A rolling
  // fragment can outlive the initial bounce off the back wall.
  r.done = !!r.finishAt && r.tick - r.finishAt >= HZ * 1.6 && !r.projectiles.length && !r.falling.length
}
