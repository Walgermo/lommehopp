// Fixed-step loose snow. One mass unit is the assembled toy. Coefficients
// are gameplay approximations, independent of rendering quality.
const clamp = (x) => Math.max(0, Math.min(1, x))
function release(r, oldFlight) {
  if (
    r.jump ||
    r.air ||
    r.v < 6 ||
    r.deep < 0.14 ||
    r.hard > 0.51 ||
    !r.support ||
    r.tick - (r.slide?.tick ?? -999) < 380
  )
    return
  const grade = Math.hypot(r.support.hs, r.support.hx)
  const cut = Math.abs(r.lean) * Math.min(1.3, r.load)
  const landing = oldFlight > 2.2
  if (grade < 0.29 || (!landing && cut < 0.55)) return
  const power = clamp((0.4 + r.deep) * (0.52 + grade) * (0.41 + cut * 0.51 + (landing ? 0.38 : 0)))
  // The cutting edge releases a moving wedge alongside the plate.
  // Straight landings mainly shed a wake that a fast rider can outrun.
  r.snowTrail = null
  r.slide = {
    depth: r.deep,
    edge: clamp(cut),
    yaw: r.yaw,
    tick: r.tick,
    x: r.x,
    s: r.s,
    v: r.v,
    vx: r.vx,
    side: r.lean > 0 ? -1 : 1,
    power,
  }
}
// Cohesion is lost once the surface shears. A moving parcel has lower
// friction than a settled one. Entrain a finite amount per eroded cell.
export function simulateSlide(event, terrain, count = 140) {
  const { x, s, v, vx, side, power } = event
  let seed = event.tick
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const snow = Array.from({ length: count }, () => {
    const a = rand(),
      b = rand() - 0.5
    const wedge = rand() < 0.78 * event.edge
    const along = wedge ? rand() * 1.51 - 0.36 : -1.1 - rand() * 0.71
    const across = wedge ? -side * (0.17 + a * 0.42) : b * 0.54 + side * a * 0.2
    const c = Math.cos(event.yaw),
      d = Math.sin(event.yaw)
    const carry = wedge ? 0.64 + rand() * 0.34 : 0.23 + rand() * 0.43
    return {
      x: x + c * across + d * along,
      s: s + c * along - d * across,
      vx: carry * vx + power * (wedge ? b * 1.42 + side * 0.58 : b * 4.6 + side * a * 2.4),
      v: v * carry,
      size: 0.028 + rand() ** 2 * 0.064 * power,
      mass: 1,
      delay: Math.floor(rand() * (wedge ? 3 : 10)),
      phase: rand() * 7,
    }
  })
  // Volume weights keep the same released mass across particle counts.
  const totalMass = 26 * power * power * event.depth
  const volume = snow.reduce((a, p) => a + p.size ** 3, 0)
  for (const p of snow) p.weight = (totalMass * p.size ** 3) / volume
  const walls =
    event.walls ?? terrain.obstacles.filter((o) => Math.abs(o[0] - x) < 18 && Math.abs(o[1] - s) < 32)
  const cells = new Map()
  let step = 0
  function advance() {
    step++
    for (const p of snow) {
      if (p.delay >= step || p.rest) continue
      const i = Math.round((p.x - x) * 5),
        j = Math.round((p.s - s) * 5),
        key = i + j * 1024
      let c = cells.get(key)
      if (!c) {
        const u = x + i * 0.2,
          w = s + j * 0.2
        const [hx, hs] = terrain.slope(u, w)
        const loose = terrain.powder(u, w)
        c = { hx, hs, mu: 0.29 + 0.126 * loose - 0.134 * terrain.ice(u, w), supply: loose * 2.4 }
        cells.set(key, c)
      }
      const { hx, hs, mu } = c
      const n = Math.hypot(1, hx, hs),
        g = 9.81 / (60 * n * n)
      const speed = Math.hypot(p.v, p.vx)
      if (speed < 0.12 && Math.hypot(hx, hs) < mu + 0.19) {
        p.rest = true
        continue
      }
      const dm = Math.min(c.supply, speed * 0.00039, 2 - p.mass)
      c.supply -= dm
      const drag = (p.mass / (p.mass + dm)) * (1 - (0.001 + 0.00019 * speed))
      p.mass += dm
      p.vx = (p.vx - hx * g) * drag
      p.v = (p.v - hs * g) * drag
      const slow = Math.max(0, 1 - (mu * g * n) / Math.max(0.001, Math.hypot(p.vx, p.v)))
      p.v *= slow
      p.vx *= slow
      p.x += p.vx / 60
      p.s += p.v / 60
      for (const [u, w, , rad] of walls) {
        const dx = p.x - u,
          ds = p.s - w,
          d = Math.hypot(dx, ds)
        if (d >= rad || !d) continue
        const hit = (1.17 * Math.min(0, p.vx * dx + p.v * ds)) / (d * d)
        p.x = u + (dx * rad) / d
        p.s = w + (ds * rad) / d
        p.vx -= hit * dx
        p.v -= hit * ds
      }
    }
  }
  return {
    snow,
    event,
    get step() {
      return step
    },
    seek(t, trail) {
      // A persistent list stores just the contact poses. Scrubbing or
      // cloning a run reproduces the same displaced grains without snapshots.
      const pending = []
      for (let f = trail; f && f.step > step; f = f.previous) if (f.step <= t) pending.push(f)
      while (step < t) {
        advance()
        if (pending.at(-1)?.step === step) exchange(this, pending.pop())
      }
    },
  }
}

// Integrate drag over grains overlapping the plate in its local frame.
// Solve one inelastic exchange against their effective mass; the opposite
// impulse goes back into those same grains. No contact means no force.
export function exchange(sim, f) {
  const { x, s, vx, v, yaw } = f
  const c = Math.cos(yaw),
    d = Math.sin(yaw)
  let mass = 0,
    ax = 0,
    as = 0,
    offset = 0
  const width = f.fallen ? 0.76 : 0.48
  const touched = []
  for (const p of sim.snow) {
    if (p.delay >= sim.step || p.rest) continue
    const dx = p.x - x,
      ds = p.s - s
    const along = c * ds + d * dx,
      across = c * dx - d * ds
    const overlap =
      clamp((width + p.size - Math.abs(across)) / 0.31) * clamp((1.14 + p.size - Math.abs(along)) / 0.38)
    if (!overlap) continue
    const m = overlap * p.mass * p.weight
    mass += m
    ax += m * (p.vx - vx)
    as += m * (p.v - v)
    offset += m * across
    touched.push([p, overlap])
  }
  if (!mass) return
  const k = (f.fallen ? 0.19 : 0.115) / (1 + mass)
  const ux = ax * k,
    us = as * k
  for (const [p, w] of touched) {
    p.vx -= (w * ux) / mass
    p.v -= (w * us) / mass
  }
  return { ux, us, mass, offset: offset / mass }
}

const simulations = new WeakMap()
export function pushBySnow(r, terrain, oldFlight) {
  release(r, oldFlight)
  const e = r.slide
  if (e?.tick === r.tick)
    e.walls = terrain.obstacles.filter((o) => Math.abs(o[0] - r.x) < 24 && Math.abs(o[1] - r.s) < 44)
  if (!e) return
  const ticks = r.tick - e.tick
  if (ticks >= 372) {
    r.snowLoad = r.snowRoll = r.snowSpin = r.burial = 0
    r.slide = r.snowTrail = null
    simulations.delete(r)
    return
  }
  if (ticks % 2 || !ticks) return
  let sim = simulations.get(r)
  if (sim?.event !== e || sim.step >= ticks / 2) {
    sim = simulateSlide(e, terrain)
    simulations.set(r, sim)
  }
  sim.seek(ticks / 2, r.snowTrail)
  let torque = 0,
    pressure = 0
  if (!r.air) {
    const { x, s, vx, v, yaw } = r
    const pose = { x, s, vx, v, yaw, step: sim.step, previous: r.snowTrail }
    const hit = exchange(sim, pose)
    if (hit) {
      r.snowTrail = pose
      const { ux, us, mass, offset } = hit
      const { hx, hs } = r.support
      r.vx += ux
      r.v += us
      r.vy += hx * ux + hs * us
      pressure = clamp(mass / 4.2)
      const cross = ux * Math.cos(yaw) - us * Math.sin(yaw)
      // Flow under one edge lifts that side, while the rubber body
      // resists lateral acceleration. Leaning into the load can recover it.
      torque = cross * 1.65 + pressure * offset * 1.34
    }
  }
  r.snowLoad = (r.snowLoad || 0) * 0.76 + pressure * 0.24
  const roll = r.snowRoll || 0
  // Once both edges are buried, the snow supports the ski instead of
  // the firm bed. Restoring torque decays and sustained lean tips the toy.
  r.burial = clamp((r.burial || 0) + (pressure > 0.6 ? (pressure - 0.6) * 0.015 : -0.044))
  const spin =
    (r.snowSpin || 0) +
    torque -
    roll * (0.97 - 0.54 * r.burial) -
    r.lean * r.snowLoad * (0.36 + 0.33 * r.burial)
  r.snowSpin = spin * 0.89
  r.snowRoll = roll + r.snowSpin / 60
  if (!r.air && pressure > 0.15 && Math.abs(r.snowRoll) > 0.51) {
    r.swept = true
    r.reason = 'Tatt av løssnøskred'
  }
}
