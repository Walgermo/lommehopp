// Play and replay share this fixed clock. All scored motion, including the
// largest flying piece of each prop, lives here, independent of the renderer.
import { CHIMNEY_BONUS, FINALE } from './chimney.js'
import { SKI_TIP, SKI_TAIL, SKI_HALF_WIDTH, BODY_HEIGHT } from './scale.js'
import { OBJECTS, TABLE, SILL, LINTEL } from './layout.js'
import { HOLD } from './fireworks-show.js'

export const HZ = 120
const DT = 1 / HZ
const CHAIN = 1.35 * HZ
const TURN = Math.PI * 2
const { abs, min, max, atan, hypot, sign, round } = Math
const clamp = (x, a, b) => max(a, min(x, b))

export const START = -38
export const LIP = 14
const GRAVITY = 17
// A steep powder run eases through a compression into the takeoff.
// Match height and tangent at the start of the radius.
export function ground(s, x = 0) {
  if (s >= LIP) return max(0, (18 - s) * 0.15)
  const d = LIP - s
  const profile = 0.6 - 0.16 * d + 0.94 * (d > 10 ? d - 5 : (d * d) / 20)
  const drift =
    0.052 * Math.sin(0.64 * s - 0.76 * x) +
    0.028 * Math.sin(1.61 * x + 0.49 * s) +
    0.014 * Math.sin(1.37 * s + 0.59 * x)
  const bank = 0.022 * x * x * (0.64 + 0.34 * Math.sin(0.89 * s + x * 0.44))
  const k = clamp((LIP - s) / 2.8, 0, 1)
  return profile + (drift + bank) * k * k * (3 - 2 * k)
}

function gradient(s, x) {
  const end = min(s + 0.6, LIP)
  return (ground(end, x) - ground(s - 0.6, x)) / (end - s + 0.6)
}

export function freshRun() {
  const pitch = atan(gradient(START, 0))
  return {
    tick: 0,
    s: START,
    x: 0,
    y: ground(START),
    speed: 7,
    angle: 9,
    v: 7 * Math.cos(pitch),
    vx: 0,
    vy: 7 * Math.sin(pitch),
    pitch,
    roll: 0,
    yaw: 0,
    lean: 0,
    spin: 0,
    spinTo: 0,
    tumbling: false,
    air: false,
    lift: 0,
    shock: 0,
    jumpAt: -HZ,
    landAt: -HZ,
    slideAt: 0,
    wallAt: -HZ,
    hearthAt: 0,
    fireworksAt: 0,
    chimneyAt: 0,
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
  }
}

// Only test props within the same two-metre strip. Transform the upright
// player capsule or flying sphere into each rotated box's local frame.
const empty = []
const bins = Array.from({ length: 26 }, () => [])
const supported = OBJECTS.map(() => [])
for (const o of OBJECTS) {
  const cos = Math.cos(o.angle)
  const sin = Math.sin(o.angle)
  const halfS = (abs(sin) * o.w + abs(cos) * o.d) / 2
  const box = { o, cos, sin, halfS, halfX: (abs(cos) * o.w + abs(sin) * o.d) / 2 }
  const range = halfS + 0.55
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
function strike(r, o, p, offset, fall = false, contact = p) {
  const direct = p === r
  const pane = o.kind === 'window'
  const charged = direct && hypot(p.vx, p.v, p.vy) >= 16
  const source = direct ? -1 : p.id
  const depth = direct ? 0 : p.depth + 1
  const roast = o.kind === 'ribbe'
  const table = o.kind === 'banquet'
  const big = !roast && max(o.w, o.h, o.d) >= 0.9
  const speed = hypot(p.vx, p.v)
  const power = direct ? min(22, speed * 0.87 + 1.2) : speed * (fall ? 0.7 : 0.83)
  const push = p.vx / max(1, speed) - offset * 0.86
  const forward = p.v / max(1, speed)
  const scale = power / max(0.5, hypot(push, forward))
  // The trestles buckle outwards. A high-speed impact launches a plank
  // down the runner instead. The plates fan out towards the chairs.
  const fan = fall && OBJECTS[source].kind === 'banquet'
  const vx = push * scale + (fan ? o.x * 3.2 : 0)
  const v = forward * scale * (table && !charged ? 0.54 : 1)
  const suspended = o.kind === 'chandelier' || o.kind === 'bell'
  let vy
  if (suspended) vy = -3.6
  else if (roast) vy = charged ? 7.6 : 5.3
  else if (charged) vy = clamp(3.7 + abs(p.vy) * 0.46, 3.7, 7.6)
  else if (fan) vy = 3.1 + 1.8 * abs(o.x)
  else vy = fall ? 3.9 : direct ? 3.3 : 2.6

  r.broken[o.id] = 1
  if (o.kind === 'fyrverkeri') r.fireworksAt = r.tick
  if (!direct) r.secondary++
  // Glass pays a flat bonus without advancing the furniture multiplier.
  if (!pane) {
    r.combo++
    r.bestCombo = max(r.bestCombo, r.combo)
    r.expires = r.tick + CHAIN
    r.multiplier = min(4, 1 + Math.floor((r.combo - 1) / 4) * 0.5)
  }
  // An angled entry trades the easy chain down the table for more
  // valuable furniture and a chance to bank debris across the room.
  const precision = suspended ? 12 : o.zone === 'feast' ? 1 : o.points >= 300 ? 7 : 3.5
  const bonus = direct ? (charged ? 1.75 : 1) * precision : fall ? 0.46 : 0.74 + min(4, depth) * 0.12
  if (roast) r.platters++
  const sweep = roast && r.platters === TABLE.length
  const points = pane
    ? o.points
    : round(o.points * r.multiplier * bonus * clamp(0.65 + speed * 0.065, 0.85, 1.3)) + (sweep ? 2500 : 0)
  r.score += points
  // The suspension chains reach the rafters. The heavy fragment starts
  // at the bottom of the chandelier or bell.
  const event = {
    tick: r.tick,
    id: o.id,
    source,
    depth,
    fall,
    charged,
    sweep,
    contactX: contact.x,
    contactY: contact.y,
    contactS: contact.s,
    x: pane ? contact.x : o.x,
    y: pane ? contact.y : o.y + (suspended ? 0.8 : o.h / 2),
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
  const radius = clamp((o.w + o.h + o.d) * 0.11, 0.026, 0.5)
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
  if (roast || o.kind === 'snowman') return
  r.lift = 0
  // Deflect around the struck edge, spending kinetic energy even on a
  // glancing blow. A low line ploughs through the legs. A descending
  // skier skipping off the top turns more of that energy into a tumble.
  const deflect = offset * (big ? 0.32 : 0.085)
  const retain = big ? (table ? 0.87 : 0.76) : 0.97
  const lateral = p.vx + deflect * speed
  const scaleAfterHit = (retain * speed) / max(0.001, hypot(lateral, p.v))
  r.vx = lateral * scaleAfterHit
  r.v *= scaleAfterHit
  if (table && r.y > o.h - 0.09 && r.vy <= 0) {
    // Let the little ski skip off the board as the trestles fold. The
    // next bay can still catch a descending toy after the first skip.
    r.y = o.h
    r.vy = min(2.9, 0.095 * speed + abs(r.vy) * 0.24)
    r.air = true
    if (!r.tumbling) r.spinTo += TURN
  } else if (big && !suspended && r.vy < 1 && speed > 5 && r.y < o.y + o.h) {
    r.vy = min(5.5, speed * 0.18 + max(0, -r.vy) * 0.32)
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
      for (const box of bins[Math.floor(p.s / 2)] ?? empty) {
        const { o } = box
        if (
          r.broken[o.id] ||
          o.support === p.id ||
          OBJECTS[p.id].support === o.id ||
          !touches(box, p, p.y, p.y, rad)
        )
          continue
        // A saucer can shatter another cup. To topple a cabinet or
        // another table takes a solid piece, or a high-speed hit.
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

// Bank the last few metres of the approach. Keeping the edge inboard
// leaves room to carry a diagonal carve all the way through the window.
function approach(r, mask) {
  const steer = ((mask >> 3) & 1) - ((mask >> 2) & 1)
  const lift = (mask & 1) - ((mask >> 1) & 1)
  const target = lift > 0 ? 22 : lift < 0 ? 7 : 9
  r.angle += clamp(target - r.angle, -32 * DT, 32 * DT)
  r.lean += (steer - r.lean) * 10 * DT
  const slope = gradient(r.s, r.x)
  const grip = 1 / hypot(1, slope)
  // Resolve gravity along the snow. Carving sheds speed through skidding.
  r.speed += (-9.81 * slope * grip - 0.00135 * r.speed ** 2 - 0.74 * abs(r.lean)) * DT
  const drift = r.lean * 0.38
  r.v = r.speed * grip * Math.sqrt(1 - drift ** 2)
  r.vx = drift * r.speed
  r.vy = slope * r.v
  const dt = min(DT, (LIP - r.s) / r.v)
  r.x = clamp(r.x + dt * r.vx, -2.65, 2.65)
  r.s += dt * r.v
  r.y = ground(r.s, r.x)
  if (r.s < LIP) return
  r.jumpAt = r.tick
  r.air = true
  const pitch = (r.angle * TURN) / 360
  const horizontal = r.speed * Math.cos(pitch)
  r.vx = horizontal * drift
  r.v = Math.sqrt(horizontal ** 2 - r.vx ** 2)
  r.vy = r.speed * Math.sin(pitch)
  // At a high angle the exposed deck carries lift until the first
  // solid impact. A flat shot dives back down onto the place settings.
  r.lift = 4.9 * clamp((r.angle - 9) / 13, 0, 1)
  fly(r, DT - dt)
}

function rebound(r, normalSpeed) {
  r.lift = 0
  r.wallAt = r.tick
  r.shock = max(r.shock, min(1, normalSpeed / 10))
  if (normalSpeed > 5) {
    r.vy = max(r.vy, min(5.6, normalSpeed * 0.32))
    r.air = true
    if (!r.tumbling) r.spinTo += TURN
  }
}

function fly(r, dt) {
  r.lean *= 1 - dt * 5
  r.x += r.vx * dt
  r.s += r.v * dt
  const gravity = GRAVITY - r.lift
  r.y += (r.vy - 0.5 * gravity * dt) * dt
  r.vy -= gravity * dt
  if (r.s < 18 && r.v >= 0) return

  if (abs(r.x) > 9.63) {
    r.x = sign(r.x) * 9.63
    rebound(r, abs(r.vx))
    r.vx *= -0.68
  }
  // The raised hearth projects into the room. Catch the side of the
  // stonework too, so a diagonal slide cannot teleport to its front.
  if (r.s > 48.23 && abs(r.x) < 2.7 && abs(r.x - r.vx * dt) >= 2.7 && r.s - r.v * dt > 48.23) {
    r.x = sign(r.x) * 2.7
    rebound(r, abs(r.vx))
    r.vx *= -0.58
  }
  const hearth = abs(r.x) < 2.7
  const wall = hearth ? 48.23 : 49.63
  if (r.s > wall) {
    const overshoot = r.s - wall
    r.s = wall
    if (r.v > 0) {
      if (hearth) r.hearthAt = r.tick
      // Firebrick jambs, the 302 mm slate sill and the iron lintel in
      // fireplace.py. Intersect the opening at the crossing, not a
      // full tick later when a passing ski can be 20 cm farther on.
      const late = overshoot / r.v
      const x = r.x - late * r.vx
      const y = r.y - late * (r.vy + 0.5 * gravity * late)
      if (hearth && Math.abs(x) < 1.55 - SKI_TIP && y >= 0.302 && y + BODY_HEIGHT < 2.386) {
        r.x = x
        r.y = y
        r.chimneyAt = r.finishAt = r.tick
        r.score += CHIMNEY_BONUS
        r.v = r.vx = r.vy = r.lean = 0
        r.air = false
        return
      }
      rebound(r, r.v)
      r.v *= -0.55
    }
  } else if (r.s < 18.3 && r.v < 0) {
    r.s = 18.3
    rebound(r, -r.v)
    r.v *= -0.55
  }
  if (r.y > 5.2) {
    r.y = 5.2
    r.vy = -abs(r.vy) * 0.48
  }
  if (r.y > 0) return
  if (r.air) {
    r.lift = 0
    r.slideAt ||= r.tick
    r.landAt = r.tick
    r.shock = max(r.shock, min(0.9, -r.vy / 10))
    r.v *= 0.9
    r.vx *= 0.87
  }
  r.y = 0
  r.air = r.vy < -3
  r.vy = r.air ? -r.vy * 0.33 : 0
  // Sliding loses a fixed amount of speed per second. No motor or
  // minimum forward speed can push a wreck through another object.
  const speed = hypot(r.v, r.vx)
  const brake = max(0, 1 - (5.9 * dt) / max(speed, 0.001))
  r.v *= brake
  r.vx *= brake
}

// A fast tick can travel farther than the entire toy. Sweep the deck
// and the torso separately so the nose clips glass before the boots,
// without a human-sized invisible bumper. The existing trail supplies
// the previous pose, including on a replay seek.
function contacts(r) {
  const from = r.trail.at(-1) ?? r
  const dx = r.x - from.x,
    dy = r.y - from.y,
    ds = r.s - from.s
  const samples = max(1, Math.ceil(hypot(dx, dy, ds) / (SKI_HALF_WIDTH * 1.5)))
  const cos = Math.cos(r.yaw),
    sin = Math.sin(r.yaw)
  const pitch = r.pitch + r.spin
  const rise = Math.sin(pitch),
    reach = Math.cos(pitch)
  const point = { x: 0, y: 0, s: 0 }
  const height = r.slideAt ? 0.045 : BODY_HEIGHT
  for (let j = 1; j <= samples; j++) {
    const u = j / samples
    const x = from.x + u * dx,
      y = from.y + u * dy,
      s = from.s + u * ds
    const nearby = bins[Math.floor(s / 2)] ?? empty
    for (const box of nearby) {
      const { o } = box
      if (
        r.broken[o.id] ||
        abs(o.x - x) > box.halfX + SKI_TIP + SKI_HALF_WIDTH ||
        abs(o.s - s) > box.halfS + SKI_TIP + SKI_HALF_WIDTH
      )
        continue
      // The ski is two decimetres long, the blade of a knife only two
      // centimetres wide. Sample both ends and the intervening span.
      let radius = SKI_HALF_WIDTH
      let hit = false
      for (let i = 0; i <= 7; i++) {
        const span = SKI_TIP - ((SKI_TIP + SKI_TAIL) * i) / 7
        point.x = x + sin * reach * span
        point.s = s + cos * reach * span
        point.y = max(0, y + rise * span) + 0.006
        if (touches(box, point, point.y, point.y, radius)) {
          hit = true
          break
        }
      }
      if (!hit) {
        radius = 0.022
        point.x = x
        point.s = s
        point.y = y + height * 0.5
        if (!touches(box, point, y + radius, y + height - radius, radius)) continue
      }
      strike(r, o, r, (point.x - o.x) / (box.halfX + radius), false, point)
    }
  }
}

export function step(r, mask) {
  if (r.done) return
  r.tick++
  r.shock *= 0.92
  if (r.tick >= r.expires) {
    r.combo = 0
    r.multiplier = 1
  }
  if (r.jumpAt < 0) approach(r, mask)
  else if (!r.finishAt) fly(r, DT)
  if (r.s > 14 && !r.finishAt) contacts(r)
  if (!r.finishAt && !r.air && !r.v && !r.vx && r.jumpAt >= 0) r.finishAt = r.tick
  scatter(r)
  r.chain = max(0, (r.expires - r.tick) / CHAIN)
  r.tumbling = r.spin < r.spinTo
  const tilt = r.pitch + r.spin
  r.spin = min(r.spinTo, r.spin + min(12.6, 4 + (r.spinTo - r.spin) * 9) * DT)
  r.pitch = tilt + (atan(r.vy / max(r.v, 4)) - tilt) * 10 * DT - r.spin
  // A sustained carve can reach the bank before the lip. Ease the ski
  // back down the fall line until the bank releases it at takeoff.
  const edge = clamp((r.x * sign(r.lean) - 2.2) / 0.45, 0, 1) * clamp((LIP - r.s) / 6, 0, 1)
  r.yaw = atan(r.vx / max(4, r.v)) * (1 - 0.84 * edge)
  r.roll += (r.lean * 0.31 + Math.sin(r.spin) * 0.47 - r.roll) * 12 * DT
  r.trail.push({ tick: r.tick, x: r.x, y: r.y, s: r.s, vx: r.vx, vy: r.vy, v: r.v, air: r.air })
  if (r.trail.length > HZ / 2) r.trail.shift()
  // Let the last bank shot pay out while the skier settles. A rolling
  // fragment can outlive the initial bounce off the back wall.
  r.done =
    !!r.finishAt &&
    r.tick - r.finishAt >= HZ * (r.chimneyAt ? FINALE : 0.85) &&
    !r.projectiles.length &&
    !r.falling.length &&
    // A lit crate keeps the run open until its last shell has burst.
    (!r.fireworksAt || r.chimneyAt > 0 || r.tick - r.fireworksAt >= HOLD * HZ)
}
