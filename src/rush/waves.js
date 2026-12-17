// Adapted from shader-skills waterDispersion / waterWaveD and glsl-studies
// liquids 02 & 12 (MIT, see public/NOTICE.txt). Metres, seconds, +s = -z.
// Precompute the wave vectors and angular frequencies once for CPU and GPU.
const { sin, cos, sqrt, exp, hypot } = Math
export const spectrum = [
  // Long incoming swell and a cross sea, with shorter wind waves.
  [14.2, 0.078, 0.43],
  [8.1, 0.046, -0.78],
  [4.7, 0.025, 1.18],
  [3.3, 0.013, -0.19],
  // Short, oblique wind waves resolve on the close mesh. Keep the combined
  // undisturbed surface below the ice even when all seven crests coincide.
  [2.89, 0.009, 0.82],
  [2.33, 0.006, -1.01],
  [1.87, 0.004, 0.16],
].map(([length, amplitude, angle]) => {
  const k = (2 * Math.PI) / length
  return [k * sin(angle), k * cos(angle), sqrt(9.81 * k * Math.tanh(k * 9)), amplitude]
})

export function drift(r, age) {
  const speed = Math.min(24, r.stats.splash * 0.115)
  return (speed * (1 - exp(-Math.max(0, age) * 8))) / 8
}

export const strength = (r) => Math.min(1.7, 0.45 + r.stats.splash / 240)

// Keep this packet in step with the vertex path. The short, steep impact
// becomes a broader train of low waves as its energy spreads over the fjord.
export function waveHeight(x, s, time, riders = []) {
  let y = 0
  for (const [kx, kz, w, a] of spectrum) {
    const phase = sin(kx * x - kz * s - w * time)
    // Second-order Stokes correction, zero mean for every band.
    y += a * (phase + ((w * w) / 9.81) * a * (phase * phase - 0.5))
  }
  for (const r of riders) {
    if (r.finish == null) continue
    const t = time - r.finish / 1000
    if (t <= 0 || t >= 6) continue
    const d = hypot(x - (r.finishX ?? r.x), s - (r.finishS ?? r.s))
    if (d > 14) continue
    const f = (d - 1.45 * t) / (0.62 + 0.24 * t)
    y += strength(r) * 0.14 * Math.min(1, t * 8) * exp(-f * f - 0.65 * t) * sin(4.5 * d - 6.65 * t)
  }
  return y
}
