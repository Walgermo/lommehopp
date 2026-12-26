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
// Broadphase: obstacles bucketed along s, each listed in every bucket its
// reach (radius + 1.6 plus a margin) overlaps, in original order. The exact
// per-obstacle test below is unchanged, so candidates are visited in the same
// order and ties resolve as with a full scan (bit-identical, see test/golden).
// Obstacle lists are never edited after use; a new length rebuilds the index.
const BIN = 4
const MARGIN = 1.6
const grids = new WeakMap()
// Only completed seeded mountains opt into indexed freeride scoring.
// Streaming terrain and replacement lists retain the original scans.
const fixed = new WeakSet()
export function freezeMountainObstacles(obstacles) {
  for (const obstacle of obstacles) Object.freeze(obstacle)
  Object.freeze(obstacles)
  fixed.add(obstacles)
}

export function freerideCandidates(obstacles, s, from = s) {
  // Only forward passes in (from, s] fit within the bin's guaranteed overlap.
  const delta = s - from
  if (!fixed.has(obstacles) || !(delta >= 0 && delta <= MARGIN)) return obstacles
  return nearby(obstacles, s)
}

function nearby(obstacles, s) {
  if (obstacles.length < 16 || !Number.isFinite(s)) return obstacles
  let grid = grids.get(obstacles)
  if (grid?.size !== obstacles.length) {
    grid = { size: obstacles.length, bins: new Map() }
    obstacles.forEach((o, i) => {
      const reach = o[3] + MARGIN + 0.01
      for (let b = Math.floor((o[1] - reach) / BIN); b <= Math.floor((o[1] + reach) / BIN); b++) {
        const list = grid.bins.get(b)
        if (list) list.push(o)
        else grid.bins.set(b, [o])
      }
    })
    grids.set(obstacles, grid)
  }
  return grid.bins.get(Math.floor(s / BIN)) ?? none
}
const none = []
const sides = [-0.16, 0.16]
const tip = 1.36
const spacing = 0.196
const bend = tip - spacing
const probeRadius = 0.066
const edgeSpans = [-11 * spacing, spacing]

// Find the closest point along an edge in the same scaled coordinates as
// surface(). The trunk is vertical below its rounded top, so first try
// horizontal distance alone. Above the top, include the vertical term.
function edgeContact(o, base, x, y, z, side, dx, dy, dz, span) {
  const ox = x - o[0], oz = z + o[1]
  const rock = o[2] === 'rock'
  const oy = rock ? y - base + 0.16 : y - base - o[4]
  const dot = ox * dx + oz * dz
  const length2 = dx * dx + dz * dz
  let t = length2 ? -dot / length2 : 0
  if (rock || oy + t * dy > 0) {
    const scale = (o[3] + probeRadius) / (rock ? 0.92 * o[4] + probeRadius : probeRadius)
    t = -(dot + oy * dy * scale * scale) / (length2 + dy * dy * scale * scale)
  }
  // Both endpoints have already been tested.
  if (!(t > 0 && t < 1)) return
  x += t * dx
  y += t * dy
  z += t * dz
  const c = surface(o, base, x, y, z, probeRadius)
  if (c) return { ...c, x, y, z, hit: o, side, along: bend + span * t }
}

export function plateContact(r, terrain) {
  let best, between
  const sy = Math.sin(r.yaw),
    cy = Math.cos(r.yaw),
    sp = Math.sin(r.pitch),
    cp = Math.cos(r.pitch)
  const sr = Math.sin(r.roll),
    cr = Math.cos(r.roll)
  for (const o of nearby(terrain.obstacles, r.s)) {
    if (Math.abs(o[1] - r.s) > o[3] + 1.6 || Math.abs(o[0] - r.x) > o[3] + 1.6) continue
    const base = terrain.height(o[0], o[1])
    // Both edges, from upturned shovel to tail. Prefer the deepest
    // simultaneous contact, e.g. the loaded edge in a banked turn.
    for (let k = 0; k <= 12; k++)
      for (const side of sides) {
        const along = tip - k * spacing
        const f = along * cp - side * sr * sp
        const x = r.x + sy * f + side * cy * cr,
          y = r.y + along * sp + side * sr * cp + (k === 0 ? 0.092 : 0.049),
          z = -r.s - cy * f + side * sy * cr
        const c = surface(o, base, x, y, z, probeRadius)
        if (c && (!best || best.depth < c.depth)) best = { ...c, x, y, z, hit: o, side, along }
      }
    // Preserve the original impact point and rock glide whenever a sample
    // hits. Only fill gaps between samples, never inflate obstacle radii.
    // Archived tour versions used the sampled edges.
    if (best || (terrain.endless && terrain.version < 5)) continue
    for (const side of sides) {
      const f = bend * cp - side * sr * sp
      const x = r.x + sy * f + side * cy * cr
      const y = r.y + bend * sp + side * sr * cp + 0.049
      const z = -r.s - cy * f + side * sy * cr
      // From the bend to the tail, then up to the raised shovel.
      for (const span of edgeSpans) {
        const rise = span > 0 ? 0.043 : 0
        const c = edgeContact(o, base, x, y, z, side, sy * cp * span, sp * span + rise, -cy * cp * span, span)
        if (c && (!between || between.depth < c.depth)) between = c
      }
    }
  }
  return best ?? between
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
