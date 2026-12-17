// Local height field for a tumble. The origin starts at the initial hit,
// leaving more room downhill. Coordinates are world X/Z, cell size 3.75 mm.
import { clamp } from './physics.js'
const N = 512,
  cell = 24 / N,
  { min, max, abs, hypot, floor, ceil } = Math

// Scroll by whole texels so the overlapping trail stays fixed to the ground.
function scroll(data, dx, dz, channels) {
  const stride = channels * N
  if (abs(dx) >= N || abs(dz) >= N) return data.fill(0)
  if (dz > 0) data.copyWithin(0, dz * stride).fill(0, (N - dz) * stride)
  if (dz < 0) data.copyWithin(-dz * stride, 0).fill(0, 0, -dz * stride)
  if (!dx) return
  const shift = dx * channels
  for (let start = 0; start < data.length; start += stride) {
    const end = start + stride
    if (dx > 0) data.copyWithin(start, start + shift, end).fill(0, end - shift, end)
    else data.copyWithin(start - shift, start, end + shift).fill(0, start, start - shift)
  }
}

export function impactBed(terrain, snapshot, render = true) {
  const bed = snapshot?.bed ?? new Float32Array(N * N),
    loose = snapshot?.loose ?? new Float32Array(N * N)
  const pixels = snapshot || !render ? null : new Uint8Array(N * N * 2)
  let fixed = null,
    x0 = snapshot?.x0 ?? 0,
    z0 = snapshot?.z0 ?? 0,
    changed = false,
    active = !!snapshot
  function reset(x, z) {
    if (active) {
      bed.fill(0)
      loose.fill(0)
      pixels?.fill(0)
    }
    fixed = null
    active = x !== undefined
    changed = active
    if (active) {
      x0 = x - 12
      z0 = z - 18
    }
  }
  function follow({ x, z }) {
    const shift = (d) => (abs(d) > 8 ? Math.round(d / cell) : 0)
    const dx = shift(x - x0 - 12),
      dz = shift(z - z0 - 12)
    if (!active || !pixels || (!dx && !dz)) return
    // Preserve the fixed collision field used by server scoring. Only long
    // slides need a second field, and only the rendered one follows the body.
    fixed ??= impactBed(terrain, { bed: bed.slice(), loose: loose.slice(), x0, z0 })
    scroll(bed, dx, dz, 1)
    scroll(loose, dx, dz, 1)
    scroll(pixels, dx, dz, 2)
    x0 += dx * cell
    z0 += dz * cell
    changed = true
  }
  function level(x, z) {
    if (fixed) return fixed.level(x, z)
    const i = (x - x0) / cell,
      j = (z - z0) / cell
    if (!active || i < 1 || i > N - 2 || j < 1 || j > N - 2) return 0
    const k = floor(j) * N + floor(i),
      a = i - floor(i),
      b = j - floor(j)
    const at = (q) => loose[q] - bed[q]
    return (1 - b) * ((1 - a) * at(k) + a * at(k + 1)) + b * ((1 - a) * at(k + N) + a * at(k + N + 1))
  }
  function mark(k) {
    if (!pixels) return
    pixels[k * 2] = Math.round(min(255, bed[k] * 2000))
    pixels[k * 2 + 1] = Math.round(min(255, loose[k] * 2000))
    changed = true
  }
  // A rounded contact compresses fresh snow. Only newly displaced
  // material can form a rim or spray, even under a stationary load.
  function stamp(x, z, radius, depth, vx, vz, fraction) {
    const u = (x - x0) / cell,
      v = (z - z0) / cell,
      r = radius / cell
    if (!active || min(u, v, N - u, N - v) < r * 1.7 + 2) return 0
    let removed = 0,
      weights = 0
    const force = 0.68 / max(0.5, hypot(vx, vz))
    const x1 = ceil(u - r * 1.65),
      x2 = floor(u + r * 1.65),
      z1 = ceil(v - r * 1.65),
      z2 = floor(v + r * 1.65)
    const ring = (a, b, q) => max(0, 1 - abs(q - 1.25) * 2.5) * (1 + (force * (vx * a + vz * b)) / q)
    for (let j = z1; j <= z2; j++)
      for (let i = x1; i <= x2; i++) {
        const a = (i - u) / r,
          b = (j - v) / r,
          q = Math.sqrt(a * a + b * b)
        if (q > 0.85) weights += ring(a, b, q)
        if (q >= 1) continue
        const k = j * N + i
        const pressure = 1 - q * q
        const cut = max(0, depth * pressure - bed[k])
        const push = loose[k] * pressure
        if (cut + push < 0.00001) continue
        removed += cut * fraction + push
        bed[k] += cut
        loose[k] -= push
        mark(k)
      }
    if (removed > 0 && weights > 0) {
      for (let j = z1; j <= z2; j++)
        for (let i = x1; i <= x2; i++) {
          const a = (i - u) / r,
            b = (j - v) / r,
            q = Math.sqrt(a * a + b * b)
          if (q <= 0.85 || q >= 1.65) continue
          const k = j * N + i
          loose[k] = min(0.093, loose[k] + (removed * ring(a, b, q)) / weights)
          mark(k)
        }
    }
    return removed * cell * cell
  }
  function outside(x, z) {
    return x < x0 || z < z0 || x >= x0 + N * cell || z >= z0 + N * cell
  }
  function press(p) {
    const { pos, n, metal, v, impact, radius, inv } = p
    // Project the sphere to the actual tangent point on sloped snow.
    const x = pos.x - n.x * radius,
      z = pos.z - n.z * radius
    if (outside(x, z)) return 0
    const powder = terrain.powder(x, -z),
      hard = terrain.ice(x, -z)
    const slip = hypot(v.x, v.z)
    const load = clamp(impact / 6 + 0.038 * slip + 0.115 / inv)
    const depth = (0.029 + 0.092 * powder) * (1 - 0.85 * hard) * (0.32 + 0.65 * load) * (metal ? 0.72 : 1)
    const r = (metal ? 0.09 : radius * 1.15) * (0.92 + 0.43 * load)
    const volume = stamp(x, z, r, depth, v.x, v.z, 0.24 + 0.32 * load)
    return volume
  }
  function step(by, emit) {
    fixed?.step(by)
    for (const p of Object.values(by)) {
      if (!p.contact) continue
      const volume = press(p)
      if (volume > 0) emit?.(p, volume)
    }
    // Interpolate support under the rigid plate. Do not bridge an airborne
    // tip to a grounded heel, or fill in the gap under a tilted edge.
    for (const [a, b, count] of [
      ['tipL', 'mountL', 10],
      ['mountL', 'heelL', 8],
      ['tipR', 'mountR', 10],
      ['mountR', 'heelR', 8],
      ['tipL', 'tipR', 3],
      ['mountL', 'mountR', 3],
      ['heelL', 'heelR', 3],
      ['shoulderL', 'hipL', 4],
      ['shoulderR', 'hipR', 4],
      ['hipL', 'hipR', 2],
      ['shoulderL', 'shoulderR', 3],
      ['kneeL', 'hipL', 3],
      ['kneeR', 'hipR', 3],
      ['ankleL', 'kneeL', 3],
      ['ankleR', 'kneeR', 3],
    ]) {
      const p = by[a],
        q = by[b]
      if (!p?.contact || !q?.contact) continue
      for (let i = 1; i < count; i++) {
        const f = i / count
        const x = p.pos.x + (q.pos.x - p.pos.x) * f,
          z = p.pos.z + (q.pos.z - p.pos.z) * f
        if (outside(x, z)) continue
        if (p.pos.y + (q.pos.y - p.pos.y) * f - terrain.height(x, -z) > max(p.radius, q.radius) * 1.5 + 0.035)
          continue
        const depth = (0.029 + 0.092 * terrain.powder(x, -z)) * (1 - 0.85 * terrain.ice(x, -z))
        stamp(x, z, p.metal ? 0.095 : 0.12, depth * (p.metal ? 0.23 : 0.42), p.v.x, p.v.z, 0.28)
      }
    }
  }
  return {
    pixels,
    N,
    cell,
    level,
    follow,
    reset,
    step,
    get active() {
      return active
    },
    get x0() {
      return x0
    },
    get z0() {
      return z0
    },
    flush() {
      const dirty = changed
      changed = false
      return dirty
    },
  }
}
