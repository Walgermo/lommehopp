// World coordinates (downhill = -z). Rounded rock cap with the same crown
// height and buried centre as forest. Use the gradient of the ellipsoid.
export function surface(o, base, x, y, z, radius) {
  const [cx, s, type, rad, h] = o
  const dx = x - cx,
    dz = z + s
  if (Math.abs(dx) > rad + radius || Math.abs(dz) > rad + radius) return
  const rock = type === 'rock',
    b = rock ? 0.92 * h : h
  const dy = rock ? y - base + 0.16 : Math.max(0, y - base - h)
  const a = rad + radius,
    c = rock ? b + radius : radius
  const q = (dx * dx + dz * dz) / (a * a) + (dy * dy) / (c * c)
  if (q > 1) return
  const nx = dx / (a * a),
    ny = dy / (c * c),
    nz = dz / (a * a)
  const n = Math.hypot(nx, ny, nz)
  if (n < 1e-8) return { nx: 0, ny: 1, nz: 0, depth: c }
  return { nx: nx / n, ny: ny / n, nz: nz / n, depth: (1 - q) / (2 * n) }
}
export function plateContact(r, terrain) {
  let best
  for (const o of terrain.obstacles) {
    if (Math.abs(o[1] - r.s) > o[3] + 1.6 || Math.abs(o[0] - r.x) > o[3] + 1.6) continue
    const base = terrain.height(o[0], o[1])
    const sy = Math.sin(r.yaw),
      cy = Math.cos(r.yaw),
      sp = Math.sin(r.pitch),
      cp = Math.cos(r.pitch)
    const sr = Math.sin(r.roll),
      cr = Math.cos(r.roll)
    // Both edges, from upturned shovel to tail. Prefer the deepest
    // simultaneous contact, e.g. the loaded edge in a banked turn.
    for (let k = 0; k <= 12; k++)
      for (const side of [-0.16, 0.16]) {
        const along = 1.36 - k * 0.196
        const f = along * cp - side * sr * sp
        const x = r.x + sy * f + side * cy * cr,
          y = r.y + along * sp + side * sr * cp + (k === 0 ? 0.092 : 0.049),
          z = -r.s - cy * f + side * sy * cr
        const c = surface(o, base, x, y, z, 0.066)
        if (c && (!best || best.depth < c.depth)) best = { ...c, x, y, z, hit: o, side, along }
      }
  }
  return best
}

// A descending base can glance off the crown. The shovel, flanks and hard
// normal impacts still catch. Speeds and distances are in simulation units.
export function rideRock(r, hit, previousY) {
  const { hit: rock, ny, nz, along, depth } = hit
  if (rock[2] !== 'rock' || depth > 0.11 || Math.abs(r.roll) > 0.3) return false
  const last = r.rockTap
  const sliding = last && last.hit[0] === rock[0] && last.hit[1] === rock[1]
  const trailing = sliding && along < -0.5 && nz < 0
  if (ny < (trailing ? 0.35 : sliding && nz < 0 ? 0.78 : 0.86)) return false
  if (!sliding && (r.air < 0.08 || r.flight < 0.25 || r.vy >= 0 || along > 1.18)) return false
  // Both edge probes touch on a centred landing. Cancel their opposing
  // sideways impulses instead of letting sample order kick the ski left.
  const offset = r.x - rock[0] + along * Math.cos(r.pitch) * Math.sin(r.yaw)
  if (Math.abs(offset) > rock[3] * 0.52 + 0.08) return false
  const nx = Math.abs(offset) < 0.16 ? 0 : hit.nx
  const slope = (nx * Math.sin(r.yaw) - nz * Math.cos(r.yaw)) * Math.cos(r.pitch) + ny * Math.sin(r.pitch)
  const incoming = nz * r.v - nx * r.vx - ny * r.vy
  const limit = Math.min(6.6, 0.38 * Math.hypot(r.v, r.vx, r.vy))
  // As the tip touches down the tail can still be on the downhill face.
  // Unload it by rotating the ski clear, without lifting its centre.
  if (trailing && incoming <= limit && (incoming <= 0 || Math.abs(slope) <= 0.29)) {
    const arm = -along * (ny * Math.cos(r.pitch) + nz * Math.sin(r.pitch))
    if (arm > 0.3) {
      r.pitch -= Math.min(0.16, depth / arm)
      r.flight = 0
      return true
    }
  }
  if (Math.abs(slope) > 0.29 || incoming > limit || (!sliding && incoming <= 0)) return false
  const force = limit > 0 ? Math.max(0, incoming) / limit : 0
  if (!sliding) {
    r.rockTap = { ...hit, tick: r.tick, v: r.v, vx: r.vx, vy: r.vy, force }
    r.shock = Math.max(r.shock, 0.22 + 0.55 * force)
  }
  // Inelastic glide. The cap supports the base until it passes the crest.
  // Resolve overlap geometrically and never launch the ski off the rock.
  const impulse = Math.max(0, incoming) / (nx * nx + ny * ny + nz * nz)
  const keep = sliding ? 1 : 0.97 - 0.045 * force
  r.v = (r.v - impulse * nz) * keep
  r.vx = (r.vx + impulse * nx) * keep
  r.vy = Math.min(0, r.vy + impulse * ny) * keep
  // Let the snow absorb small overlaps rather than lifting the skier.
  const correction = Math.min((depth + 0.004) / ny, Math.max(0, previousY - r.y))
  r.y += correction
  r.air += correction
  r.flight = 0
  return true
}
