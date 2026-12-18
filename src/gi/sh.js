/**
 * RGB spherical harmonics for diffuse irradiance (L0 + L1).
 * Layout per probe: [L0r,L0g,L0b, L1xr,L1xg,L1xb, L1yr,L1yg,L1yb, L1zr,L1zg,L1zb] (12 floats)
 * plus a validity weight in a parallel array.
 */

export const SH_FLOATS = 12

/** Cosine-lobe SH projection weights (Ramamoorthi / Sloan). */
const C0 = 0.28209479177387814 // 0.5 * sqrt(1/π)
const C1 = 0.4886025119029199 // 0.5 * sqrt(3/π)
const A0 = 3.141592653589793 // π · L0 band
const A1 = 2.0943951023931953 // (2π/3) · L1 band

export function createSh() {
  return new Float32Array(SH_FLOATS)
}

/** Accumulate radiance from direction (unit) with solid-angle weight. */
export function accumulateSh(sh, dx, dy, dz, r, g, b, weight) {
  const w = weight
  sh[0] += r * C0 * w
  sh[1] += g * C0 * w
  sh[2] += b * C0 * w
  sh[3] += r * C1 * dx * w
  sh[4] += g * C1 * dx * w
  sh[5] += b * C1 * dx * w
  sh[6] += r * C1 * dy * w
  sh[7] += g * C1 * dy * w
  sh[8] += b * C1 * dy * w
  sh[9] += r * C1 * dz * w
  sh[10] += g * C1 * dz * w
  sh[11] += b * C1 * dz * w
}

/**
 * Evaluate irradiance for a unit normal. Applies cosine band factors so a
 * uniform white radiance field of intensity L yields ≈ πL on an unoccluded normal.
 */
export function evaluateSh(sh, nx, ny, nz, out = new Float32Array(3)) {
  out[0] = A0 * sh[0] * C0 + A1 * (sh[3] * nx + sh[6] * ny + sh[9] * nz) * C1
  out[1] = A0 * sh[1] * C0 + A1 * (sh[4] * nx + sh[7] * ny + sh[10] * nz) * C1
  out[2] = A0 * sh[2] * C0 + A1 * (sh[5] * nx + sh[8] * ny + sh[11] * nz) * C1
  return out
}

export function scaleSh(sh, scale) {
  for (let i = 0; i < SH_FLOATS; i++) sh[i] *= scale
}

export function copySh(dst, src) {
  dst.set(src)
}

export function addSh(dst, src, scale = 1) {
  for (let i = 0; i < SH_FLOATS; i++) dst[i] += src[i] * scale
}

export function clampShNonNegativeL0(sh) {
  sh[0] = Math.max(0, sh[0])
  sh[1] = Math.max(0, sh[1])
  sh[2] = Math.max(0, sh[2])
}
