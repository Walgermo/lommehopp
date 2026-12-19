import { GATES, HZ } from './physics.js'

const { abs, cos, exp, max, min, sin } = Math
const stride = HZ / 60
const contactRadius = 0.44 + 0.2 // cone radius plus half the ski width

// Match the two sides of the spray sheet. Positive roll loads the left edge.
export function edgeLoad(roll, side) {
  return max(0.46, 1 - side * 2.63 * roll)
}

// Render-only contact history. The wave solver runs at 60 Hz on both backends.
// Buoys respond to the passing ski or the travelling wave, never to wall time.
export function createPondWake(field) {
  const buoys = GATES.flatMap((gate) =>
    [-1, 1].map((side) => ({
      side,
      s: gate.s,
      home: gate.x + side * gate.half,
    })),
  )
  let lastTick, lastX, lastS, lastRoll
  function clear() {
    lastTick = lastX = lastS = lastRoll = 0
    for (const b of buoys) {
      b.x = b.home
      b.lift = b.tilt = b.push = b.energy = 0
      b.front = -2
      b.arrival = Infinity
    }
  }
  clear()

  function respond(b, t, x, s, yaw, crash) {
    if (b.arrival === Infinity) {
      const ahead = b.s - s
      if (crash ? abs(ahead) > 6 : ahead > 1.1 || ahead < -0.55) return
      const offset = b.home - x - (crash ? 0 : max(0, ahead) * Math.tan(yaw))
      const distance = crash ? Math.hypot(offset, ahead) : abs(offset)
      if (distance > 6 || (!crash && ahead > 0 && distance > contactRadius)) return
      const contact = max(0, 1 - distance / contactRadius)
      b.push = (Math.sign(offset) || b.side) * contact
      b.arrival = t + Math.round((max(0, distance - contactRadius) * HZ) / 6)
      b.energy = (crash ? 1.25 : 1) * (1 - distance / 6)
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
    const tick = Math.floor(r.tick / stride) * stride
    if (tick <= lastTick) return
    if (r.entryAt) {
      const start = max(lastTick, tick - HZ * 0.25)
      for (let t = start + stride; t <= tick; t += stride) {
        if (t < r.entryAt) continue
        const fraction = (t - lastTick) / (tick - lastTick)
        const x = lastX + (r.x - lastX) * fraction
        const s = lastS + (r.s - lastS) * fraction
        const roll = lastRoll + (r.roll - lastRoll) * fraction
        const crash = r.crashAt && t >= r.crashAt
        if (crash) {
          // Displace the surface, then let the cavity rebound. The solver
          // transports the crest outwards instead of painting a growing disk.
          const age = (t - r.crashAt) / HZ
          if (age < 0.3) {
            const impact = exp(-age * 20)
            const rebound = exp(-(((age - 0.15) / 0.045) ** 2))
            field.disturb(x, s, 1.22 + age * 2.6, 0.14 * impact - 0.032 * rebound, 0.42 * impact)
          }
        } else if (!r.exitAt || t <= r.exitAt) {
          const c = cos(r.yaw),
            d = sin(r.yaw)
          const speed = min(1, r.v / 19)
          if (t - r.entryAt < stride) field.disturb(x, s, 1.24, 0.15 * speed, 0.43)
          const strength = speed * (0.061 + 0.034 * r.danger)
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
        for (const b of buoys) respond(b, t, x, s, r.yaw, crash)
        field.step()
      }
      field.upload()
    }
    lastTick = tick
    lastX = r.x
    lastS = r.s
    lastRoll = r.roll
  }
  return { buoys, update, clear }
}
