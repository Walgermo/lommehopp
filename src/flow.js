// A narrow band of moving granular snow. Thickness is a volume per unit area,
// velocities are in ski-local cross-track and downhill metres per second.
// Finite volume, upwind transport. The outer boundaries are closed.
const { abs, sign, min, max } = Math
export const span = 13,
  width = 2 * span + 1,
  dx = 0.055
const dt = 1 / 30,
  g = 9.81
function field() {
  return new Float32Array(width)
}
export function row(id, x, angle, bed, dxSlope = 0, dsSlope = 0) {
  return {
    id,
    x,
    angle,
    bed,
    dxSlope,
    dsSlope,
    m: field(),
    u: field(),
    v: field(),
    solid: field(),
    dm: field(),
    du: field(),
    dv: field(),
    age: 0,
  }
}
export function eject(a, side, volume, speed, shock) {
  // Seat the berm outside the ski planform (~0.28 m) so raised snow does not
  // climb the deck when the photo camera looks down the tails.
  const i = span + side * 5
  // Volume is per metre along the track. Divide by the cell width.
  const m = volume / dx
  a.m[i] += m
  a.u[i] = side * (0.35 + 0.027 * speed + 0.6 * shock)
  a.v[i] = min(2.8, speed * 0.115 + 0.82 * shock)
}
const top = (a, i) => a.bed[i] + a.solid[i] + a.m[i]
function flux(a, i, b, j, q) {
  const x = q * a.u[i],
    y = q * a.v[i]
  a.dm[i] -= q
  a.du[i] -= x
  a.dv[i] -= y
  b.dm[j] += q
  b.du[j] += x
  b.dv[j] += y
}
// Evolve at 30 Hz even if the rendering rate changes. Accelerate from
// surface pressure, apply yield friction, then advect mass and momentum.
export function flow(rows, ds) {
  for (let k = 0; k < rows.length; k++) {
    const a = rows[k],
      b = rows[k + 1]?.id === a.id + 1 ? rows[k + 1] : null,
      c = rows[k - 1]?.id === a.id - 1 ? rows[k - 1] : null
    a.age++
    for (let i = 1; i < width - 1; i++) {
      if (a.m[i] < 1e-7) continue
      const sx = a.dxSlope + (top(a, i + 1) - top(a, i - 1)) / (2 * dx)
      const sy = a.dsSlope + ((b ? top(b, i) : top(a, i)) - (c ? top(c, i) : top(a, i))) / (2 * ds)
      const u = a.u[i] - g * dt * sx,
        v = a.v[i] - g * dt * sy
      const h = Math.hypot(u, v)
      // Static angle of repose is steeper than the dynamic angle.
      const drag = g * dt * (h < 0.26 ? 0.72 : 0.46)
      const f = max(0, 1 - drag / max(h, 1e-6)) * 0.87
      a.u[i] = u * f
      a.v[i] = v * f
    }
  }
  for (let k = 0; k < rows.length; k++) {
    const a = rows[k]
    for (let i = 1; i < width - 1; i++) {
      if (a.m[i] < 1e-7) continue
      const u = a.u[i],
        v = a.v[i],
        j = i + sign(u)
      const b = rows[k + sign(v)]
      const cx = (abs(u) * dt) / dx,
        cy = (abs(v) * dt) / ds
      const budget = a.m[i] * min(1, 0.87 / (cx + cy + 1e-8))
      if (j > 0 && j < width - 1) flux(a, i, a, j, budget * cx)
      if (b && abs(a.id - b.id) === 1) flux(a, i, b, i, budget * cy)
    }
  }
  for (const a of rows) {
    for (let i = 1; i < width - 1; i++) {
      const m = a.m[i] + a.dm[i]
      if (m <= 0) continue
      const u = (a.m[i] * a.u[i] + a.du[i]) / m
      const v = (a.m[i] * a.v[i] + a.dv[i]) / m
      const settle = a.age >= 36 || m < 1e-6 ? 1 : 0.085 + 0.32 * max(0, 1 - 1.9 * Math.hypot(u, v))
      a.solid[i] += m * settle
      a.m[i] = m * (1 - settle)
      a.u[i] = u
      a.v[i] = v
      a.dm[i] = a.du[i] = a.dv[i] = 0
    }
  }
}
