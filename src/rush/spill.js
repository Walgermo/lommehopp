// Same fixed clock on the host, both split-screen views and replays.
// Only the start tick and skier impulses have to cross the wire.
import {
  PICNIC_BOARD_HALF_S,
  PICNIC_BOARD_HALF_X,
  PICNIC_FRUIT_RADIUS,
  PICNIC_GLOVE_PAD,
  PICNIC_SCALE,
} from '../diorama-scale.js'

const { abs, hypot, max, min, sqrt } = Math
const radius = PICNIC_FRUIT_RADIUS
const dt = 1 / 120

export function pyramid({ x, y, s, side }) {
  const fruit = []
  for (let n = 3; n > 0; n--)
    for (let i = 1 - n; i < n; i += 2)
      for (let j = 1 - n; j < n; j += 2)
        fruit.push({
          x: x + side * i * radius,
          s: s + j * radius,
          y: y + radius * (1 + (3 - n) * Math.SQRT2),
          vx: 0,
          vy: 0,
          v: 0,
          qx: 0,
          qy: Math.sin(fruit.length),
          qz: 0,
          qw: Math.cos(fruit.length),
          wx: 0,
          wz: 0,
          grounded: false,
          rolling: false,
        })
  return fruit
}

// Both the visible arm and the collision sphere sample this motion.
export function glovePose(t) {
  function smooth(t, a, b) {
    const u = max(0, min(1, (t - a) / (b - a)))
    return u * u * (3 - 2 * u)
  }
  const swing = smooth(t, -0.44, 0.24)
  const back = smooth(t, 0.24, 0.74)
  const startle = smooth(t, 0, 0.22) - smooth(t, 0.45, 1.46)
  const reach = swing - back
  const bump = reach - smooth(0, -0.44, 0.24)
  return { x: 1.12 - 3.8 * bump, y: 1.8 - 2.2 * bump + startle * back, s: 0.65 * bump, reach, startle, back }
}

function mitten(p, t) {
  // glovePose is authored in picnic design space; spill runs in world units.
  const a = glovePose(t - dt),
    b = glovePose(t)
  const k = PICNIC_SCALE
  return {
    x: p.x + p.side * b.x * k,
    y: p.y + b.y * k,
    s: p.s + b.s * k,
    vx: (p.side * (b.x - a.x) * k) / dt,
    vy: ((b.y - a.y) * k) / dt,
    v: ((b.s - a.s) * k) / dt,
  }
}

// Equal-mass, soft fruit. The glove is kinematic and receives no impulse.
function separate(a, b, glove) {
  const x = a.x - b.x,
    s = a.s - b.s,
    y = a.y - b.y
  const limit = glove ? radius + PICNIC_GLOVE_PAD : 2 * radius
  const d2 = x * x + s * s + y * y
  if (d2 >= limit * limit || d2 < 1e-9) return
  const d = sqrt(d2)
  const nx = x / d,
    ny = y / d,
    ns = s / d
  const closing = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny + (b.v - a.v) * ns
  const push = (limit - d) * (glove ? 1 : 0.5)
  const dv = max(0, closing) * (glove ? 1.16 : 0.61)
  a.x += nx * push
  a.y += ny * push
  a.s += ns * push
  a.vx += nx * dv
  a.vy += ny * dv
  a.v += ns * dv
  if (!glove) {
    b.x -= nx * push
    b.y -= ny * push
    b.s -= ns * push
    b.vx -= nx * dv
    b.vy -= ny * dv
    b.v -= ns * dv
  }
}

function floor(f, course, trace) {
  const { picnic, height } = course
  const { x, s } = f
  const board = abs(x - picnic.x) < PICNIC_BOARD_HALF_X && abs(s - picnic.s) < PICNIC_BOARD_HALF_S
  const y = board ? picnic.y : height(x, s)
  f.grounded = false
  if (f.y > y + 1.5) return
  const dx = board ? 0 : (height(x - 0.1, s) - height(x + 0.1, s)) * 5
  const ds = board ? 0 : (height(x, s - 0.1) - height(x, s + 0.1)) * 5
  const n = hypot(dx, 1, ds)
  const depth = radius - (f.y - y) / n
  if (depth < 0) return
  const nx = dx / n,
    ny = 1 / n,
    ns = ds / n
  f.x += nx * depth
  f.y += ny * depth
  f.s += ns * depth
  const load = max(0, -(f.vx * nx + f.vy * ny + f.v * ns))
  const ice = !board && course.surface(x, s) === 'ice'
  const bounce = load < 0.8 ? 0 : board ? 0.31 : ice ? 0.32 : 0.13
  const impulse = load * (1 + bounce)
  f.vx += nx * impulse
  f.vy += ny * impulse
  f.v += ns * impulse
  const speed = hypot(f.vx, f.vy, f.v)
  const roll = max(0, 1 - ((ice ? 0.018 : board ? 0.035 : 0.11) * load) / max(0.01, speed))
  f.vx *= roll
  f.vy *= roll
  f.v *= roll
  f.grounded = !board
  // Sample the sphere's true contact patch on a bank, not its centre.
  // Only rendering clients request tracks. Nothing extra crosses the wire.
  if (trace && !board) trace(f, f.x - nx * radius, f.s - ns * radius, load)
  // World Z is -s. Converge toward rolling without slip, carrying spin in flight.
  const grip = ice ? 0.06 : 0.25
  f.wx += grip * ((ns * f.vy - ny * f.v) / radius - f.wx)
  f.wz += grip * ((nx * f.vy - ny * f.vx) / radius - f.wz)
}

function spin(f) {
  const { qx, qy, qz, qw } = f
  const x = f.wx * dt * 0.5,
    z = f.wz * dt * 0.5,
    k = 1 / sqrt(1 + x * x + z * z)
  f.qx = k * (qx + x * qw - z * qy)
  f.qy = k * (qy + z * qx - x * qz)
  f.qz = k * (qz + z * qw + x * qy)
  f.qw = k * (qw - x * qx - z * qz)
  f.rolling = abs(f.vx) + abs(f.v) > 0.15
}

export function rollFruit(fruit, course, tick, kicks, trace) {
  for (const [at, id, x, y, s] of kicks)
    if (tick === at) {
      const f = fruit[id]
      f.vx += x / 100
      f.vy += y / 100
      f.v += s / 100
    }
  for (let step = 0; step < 2; step++) {
    const time = (tick * 2 + step + 1) * dt
    const glove = time < 0.4 ? mitten(course.picnic, time) : null
    for (const f of fruit) {
      f.vy -= 9.81 * dt
      f.x += f.vx * dt
      f.y += f.vy * dt
      f.s += f.v * dt
      if (glove) separate(f, glove, true)
    }
    for (let i = fruit.length - 1; i >= 0; i--) {
      const f = fruit[i]
      for (let j = 0; j < i; j++) separate(f, fruit[j], false)
      floor(f, course, trace)
      if (trace && !f.grounded) trace(f)
      spin(f)
    }
  }
}

// First skier approaching the bend starts the one shared event. Send the
// cue ahead of the swing so even a buffered spectator sees the wind-up.
export function stepPicnic(race) {
  const p = race.course.picnic
  if (!p) return
  if (!race.spill) {
    const lead = race.riders.find((r) => !r.dnf && r.finish == null && r.s >= p.s - 120 && r.s < p.s - 114)
    if (!lead) return
    const delay = max(0.55, 125 / max(26, lead.v) - 1.42 - 0.21 * Math.sin(p.s))
    race.spill = { at: race.tick + Math.round(delay * 60), kicks: [] }
    race.fruit = pyramid(p)
  }
  const age = race.tick - race.spill.at
  if (age === duration + settleTicks + 9) race.spill.kicks = []
  if (age >= 0 && age < duration) rollFruit(race.fruit, race.course, age, race.spill.kicks)
}

export const duration = 420
export const settleTicks = 36

// Continuous closest approach over a ski substep in the fruit's frame.
// Check both ends of the runner plus the thicker rubber body above it.
export function fruitContact(r, f, fraction) {
  const dx = (r.vx - f.vx) * dt,
    dy = (r.vy - f.vy) * dt,
    ds = (r.v - f.v) * dt
  const speed2 = dx * dx + dy * dy + ds * ds
  if (speed2 < 1e-10) return
  const sin = Math.sin(r.yaw),
    cos = Math.cos(r.yaw)
  const cp = Math.cos(r.pitch),
    sp = Math.sin(r.pitch)
  let first
  for (const [along, h, rad] of probes) {
    const offset = along * cp - h * sp
    const x = r.x + sin * offset - f.x + f.vx * dt * fraction
    const y = r.y + along * sp + h * cp - f.y + f.vy * dt * fraction
    const s = r.s + cos * offset - f.s + f.v * dt * fraction
    const u = -(x * dx + y * dy + s * ds) / speed2
    const limit = radius + rad
    const offset2 = (x + dx * u) ** 2 + (y + dy * u) ** 2 + (s + ds * u) ** 2
    if (offset2 > limit * limit) continue
    const t = u - sqrt((limit * limit - offset2) / speed2)
    if (t > 0 || u < -1 || (first && t >= first.t)) continue
    const nx = (x + t * dx) / limit,
      ny = (y + t * dy) / limit,
      ns = (s + t * ds) / limit
    const closing = -(nx * dx + ny * dy + ns * ds) / dt
    first = { t, nx, ny, ns, closing }
  }
  return first
}
const probes = [
  [1.26, 0.14, 0.17],
  [0.53, 0.09, 0.18],
  [0, 0.52, 0.26],
  [0.52, 1.25, 0.25],
  [-0.82, 0.08, 0.17],
]

export function passFruit(r, race, substep) {
  const spill = race.spill
  if (!spill || !race.fruit) return
  const age = race.tick - spill.at
  if (age < 0 || age >= duration || r.s < race.course.picnic.s - 12 || age < r.fruitCooldown) return
  let near = Infinity,
    best,
    id
  for (let i = 0; i < race.fruit.length; i++) {
    const f = race.fruit[i]
    if (abs(r.x - f.x) > 3 || abs(r.s - f.s) > 4 || abs(r.y - f.y) > 4) continue
    const hit = fruitContact(r, f, 1 - substep)
    if (hit && (!best || hit.t < best.t)) {
      best = hit
      id = i
    }
    if (r.s >= f.s && r.s - f.s < (r.v - f.v) * dt && !r.air)
      near = min(near, hypot(r.x - f.x, r.y + 0.48 - f.y) - radius - 0.26)
  }
  if (!best) {
    // Wait for the tail to clear the cluster before crediting the pass.
    if (near > 0 && near < 0.55 && !r.fruitNear) r.clearFruitAt ??= age + 8
    if (!r.fruitNear && age >= r.clearFruitAt) {
      r.fruitNear = true
      return 'miss'
    }
    return
  }
  // Soft impact with a fruit of comparable mass. Quantise only the outgoing
  // impulse. Replaying those integers avoids streaming 14 transforms per frame.
  const { nx, ny, ns, closing } = best
  const speed = hypot(r.v, r.vx, r.vy)
  // A soft peel deforms around the thin edge of a glancing ski. A
  // square hit engages the mass of the whole fruit.
  const direct = closing >= max(16, speed * 0.69)
  const pulse = closing * (direct ? 0.54 : 0.27)
  if (spill.kicks.length < 28)
    spill.kicks.push([age + 1, id, ...[nx, ny, ns].map((n) => Math.round(-n * pulse * 100))])
  if (direct) {
    const f = race.fruit[id]
    r.fruitHit = { pulse, nx, ny, ns, x: f.x + nx * radius, y: f.y + ny * radius, s: f.s + ns * radius }
  }
  r.vx += nx * pulse
  r.v += ns * pulse
  r.vy += ny * pulse
  r.shock = min(1, closing / 24)
  r.fruitCooldown = age + 14
  r.fruitNear = true
  return direct ? 'crash' : 'graze'
}
