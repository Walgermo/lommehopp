import { GATES, HZ, gatesFor, step } from './physics.js'

const { abs, cos, exp, max, min, sin } = Math
const stride = HZ / 60
const contactRadius = 0.44 + 0.2 // cone radius plus half the ski width

// Capture the render trail only during play and replay. The server uses the
// same physics step without allocating or filling a history for the renderer.
export function stepWithTrail(r, mask) {
  step(r, mask)
  if (r.entryAt) {
    const index = r.tick % TRAIL_TICKS
    const trail = (r.trail ??= [])
    const pose = (trail[index] ??= {})
    pose.tick = r.tick
    pose.x = r.x
    pose.s = r.s
    pose.roll = r.roll
    pose.yaw = r.yaw
    pose.v = r.v
    pose.vx = r.vx
    pose.danger = r.danger
  }
}

// Bounded by the longest update accepted by the game loop. Both water and
// spray sample the actual heading at contact, even after a skipped draw.
export const TRAIL_TICKS = HZ / 4
export function pondPoseAt(r, tick) {
  const pose = r.trail?.[tick % TRAIL_TICKS]
  return pose?.tick === tick ? pose : null
}

// Match the two sides of the spray sheet. Positive roll loads the left edge.
export function edgeLoad(roll, side) {
  return max(0.46, 1 - side * 2.63 * roll)
}

// Render-only contact history. The wave solver runs at 60 Hz on both backends.
// Buoys respond to the passing ski or the travelling wave, never to wall time.
// An optional shore follows the same ticks as the waves that feed it.
export function createPondWake(field, shore, hullContact = null) {
  let layout
  const buoys = []
  function select(gates) {
    layout = gates
    buoys.length = 0
    const pair = (gate, index, bank = false) =>
      [-1, 1].map((side) => ({
        index,
        bank,
        side,
        s: gate.s,
        home: gate.x + side * gate.half,
      }))
    gates.forEach((g, i) => buoys.push(...pair(g, i)))
    gates.forEach((g, i) => {
      if (g.bank) buoys.push(...pair(g.bank, i, true))
    })
    clear()
  }
  let lastTick
  function clear() {
    lastTick = 0
    for (const b of buoys) {
      b.x = b.home
      b.lift = b.tilt = b.push = b.energy = 0
      b.front = -2
      b.arrival = Infinity
    }
  }
  select(hullContact ? [] : GATES)

  function respond(b, t, r, pose, crash) {
    if (b.arrival === Infinity) {
      // Only the scored centre crossing decides which side of the ski a
      // buoy is on. A projected tip can switch sides as the skier turns.
      const crossing = r.results[b.index]
      const passed = crossing && crossing.tick <= t
      if (!passed && !crash) return
      const offset = b.home - (passed ? r.crossings[b.index] : pose.x)
      const distance = passed ? abs(offset) : Math.hypot(offset, b.s - pose.s)
      if (distance > 6) return
      const contact = max(0, 1 - distance / contactRadius)
      // A hit opens the gate. A miss pushes the near cone inwards.
      const direction = passed ? (crossing.hit ? b.side : -b.side) : Math.sign(offset) || b.side
      b.push = direction * contact
      b.arrival = (passed ? crossing.tick : t) + Math.round((max(0, distance - contactRadius) * HZ) / 6)
      b.energy = (passed ? 1 : 1.25) * (1 - distance / 6)
    }
    const age = (t - b.arrival) / HZ
    if (age < 0) return
    b.front = age < 0.4 ? 0.42 + 6 * age : -2
    if (age > 1.5) {
      b.x = b.home
      b.lift = b.tilt = 0
      return
    }
    const shift = b.push * sin(17 * age) * exp(-5.6 * age)
    const bob = b.energy * sin(21 * age) * exp(-3.4 * age)
    b.x = b.home + 1.28 * shift
    b.lift = 0.11 * bob - 0.17 * abs(shift)
    b.tilt = -0.82 * shift - b.side * 0.12 * bob
    // The leading lip and the rebound originate at the displaced cone.
    const elapsed = t - b.arrival
    if (elapsed < stride || (elapsed >= 10 && elapsed < 10 + stride)) {
      field.disturb(b.x, b.s, 0.77, (elapsed < stride ? 0.09 : -0.07) * b.energy, 0.3 * b.energy)
    }
  }

  function update(r) {
    const gates = hullContact ? layout : gatesFor(r.course)
    if (layout !== gates) select(gates)
    const tick = Math.floor(r.tick / stride) * stride
    if (tick <= lastTick) return
    if (r.entryAt) {
      const start = max(lastTick, tick - TRAIL_TICKS)
      for (let t = start + stride; t <= tick; t += stride) {
        if (t < r.entryAt) continue
        const pose = pondPoseAt(r, t) ?? r
        const { x, s, roll, yaw, v, danger } = pose
        const crash = r.crashAt && t >= r.crashAt
        if (hullContact) {
          hullContact(field, pose, (r.tick - t) / HZ)
        } else if (crash) {
          // Displace the surface, then let the cavity rebound. The solver
          // transports the crest outwards instead of painting a growing disk.
          const age = (t - r.crashAt) / HZ
          if (age < 0.3) {
            const impact = exp(-age * 20)
            const rebound = exp(-(((age - 0.15) / 0.045) ** 2))
            field.disturb(x, s, 1.22 + age * 2.6, 0.14 * impact - 0.032 * rebound, 0.42 * impact)
          }
        } else if (!r.exitAt || t <= r.exitAt) {
          const c = cos(yaw),
            d = sin(yaw)
          const speed = min(1, v / 19)
          if (t - r.entryAt < stride) field.disturb(x, s, 1.24, 0.15 * speed, 0.43)
          const strength = speed * (0.061 + 0.034 * danger)
          for (let side = -1; side <= 1; side += 2) {
            const load = edgeLoad(roll, side)
            const offset = side * 0.21
            field.disturb(
              x + offset * c - 0.28 * d,
              s - offset * d - 0.28 * c,
              0.62,
              strength * load,
              0.24 * load,
            )
          }
        }
        for (const b of buoys) respond(b, t, r, pose, crash)
        field.step()
        shore?.step(t, r)
      }
      field.upload()
    }
    lastTick = tick
  }
  return { buoys, update, clear }
}
