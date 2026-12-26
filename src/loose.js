// Passive scenery never changes a ranked run. Sweep the ski tip and the body
// separately between rendered samples, so a narrow stick can't be skipped.
export function contact(prop, a, b) {
  const ds = b.s - a.s
  const dx = b.x - a.x
  const test = (lead, back, radius, left, right, bottom, top, high) => {
    let start = 0,
      end = 1
    function clip(origin, delta, lo, hi) {
      if (!delta) return origin >= lo && origin <= hi
      const u = (lo - origin) / delta,
        v = (hi - origin) / delta
      start = Math.max(start, Math.min(u, v))
      end = Math.min(end, Math.max(u, v))
      return start <= end
    }
    if (
      !clip(a.s, ds, prop.s - lead, prop.s + back) ||
      !clip(a.x, dx, left - radius, right + radius) ||
      !clip(a.air, b.air - a.air, bottom - high, top)
    )
      return
    return start
  }
  const { x, w, h, side, base = 0 } = prop
  const ski = test(1.38, 1.08, 0.17, x - w, x + w, base, h, 0.16)
  const body = test(1, 0.1, 0.29, x - w, x + w, base, h, 1.94)
  const board = !side
    ? undefined
    : test(1, 0.1, 0.29, x + Math.min(0, side), x + Math.max(0, side), prop.boardBase ?? h - 1.56, h, 1.94)
  const at = Math.min(ski ?? Infinity, body ?? Infinity, board ?? Infinity)
  if (at <= 1) return { at, direction: Math.sign(x - a.x - dx * at) || Math.sign(x) || 1 }
}

// One shared timeline per world, including both views in split screen.
// Each response is evaluated from the impact time, never integrated per draw.
export function looseObjects() {
  const cells = new Map(),
    moving = new Set(),
    previous = new Map()
  let last = -Infinity
  function register(prop) {
    const cell = Math.floor(prop.s / 10)
    if (!cells.has(cell)) cells.set(cell, [])
    cells.get(cell).push(prop)
    return prop
  }
  function update(time, riders) {
    if (time === last) return
    if (time < last) {
      previous.clear()
      for (const p of moving) {
        p.draw(0, 1, 0)
        moving.delete(p)
      }
    }
    for (const r of riders) {
      const b = { x: r.x, s: r.s, air: r.air ?? 0, time }
      const prev = previous.get(r.id)
      previous.set(r.id, b)
      if (
        r.finish != null ||
        r.dnf ||
        (!r.v && !r.vx && !r.fall && (!prev || (prev.s === b.s && prev.x === b.x)))
      )
        continue
      const a =
        prev && time - prev.time < 0.35 && Math.abs(prev.s - b.s) < 32 && Math.abs(prev.x - b.x) < 10
          ? prev
          : b
      for (
        let i = Math.floor((Math.min(a.s, b.s) - 2) / 10);
        i <= Math.floor((Math.max(a.s, b.s) + 2) / 10);
        i++
      ) {
        const list = cells.get(i)
        if (!list) continue
        for (const p of list) {
          if (moving.has(p)) continue
          const hit = contact(p, a, b)
          if (!hit) continue
          p.start = a.time + hit.at * (time - a.time)
          p.direction = hit.direction
          p.power = Math.min(1, Math.hypot(r.v || 0, r.vx || 0) / 36)
          p.settled = false
          moving.add(p)
        }
      }
    }
    for (const p of moving)
      if (!p.settled) {
        const age = time - p.start
        p.draw(Math.min(1, age), p.direction, p.power)
        p.settled = age >= 1
      }
    last = time
  }
  return { register, update }
}

export function scatter(t, side, power, piece = 0) {
  const speed = 0.63 + 0.55 * power
  const u = 1 - (1 - t) ** 4
  const kick = t < 0.44 ? (4 * t * (0.44 - t)) / (0.44 * 0.44) : t < 0.68 ? 6 * (t - 0.44) * (0.68 - t) : 0
  return {
    dx: side * u * speed * (1.9 + 0.72 * piece),
    ds: u * speed * (3.6 - 0.48 * piece),
    lift: kick * speed * (0.9 + 0.29 * piece),
    spin: side * u * (3.8 + piece * 1.61),
  }
}

// Passive pebbles keep the authored impact times and resting places.
// Join consecutive contacts by a ballistic arc (8 cm per unit, Froude
// time scaling). Clamp to the snow where local bumps cross the chord.
export function pebbleFlight(t, side, power, x, s, height) {
  if (t <= 0 || t >= 0.68) return scatter(t, side, power)
  const start = t < 0.44 ? 0 : 0.44
  const end = t < 0.44 ? 0.44 : 0.68
  const a = scatter(start, side, power)
  const b = scatter(end, side, power)
  const u = (t - start) / (end - start)
  const dx = a.dx + (b.dx - a.dx) * u
  const ds = a.ds + (b.ds - a.ds) * u
  const y0 = height(x + a.dx, s + a.ds)
  const y1 = height(x + b.dx, s + b.ds)
  const y = y0 + (y1 - y0) * u + 4.905 * (t - start) * (end - t)
  const lift = Math.max(0, y - height(x + dx, s + ds))
  return { dx, ds, lift, spin: a.spin + (b.spin - a.spin) * u }
}
