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
        if (c && (!best || best.depth < c.depth)) best = { ...c, x, y, z, hit: o, side }
      }
  }
  return best
}
