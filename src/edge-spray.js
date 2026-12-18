// A single short burst, sampled against the simulation clock. A held turn
// must unload or change edges before it can throw another sheet of snow.
export function makeEdgeSpray() {
  const burst = new Float32Array(4) // left, right, phase, grain offset
  let last = -Infinity,
    start = -Infinity,
    edge = 0,
    height = 0,
    left = 0,
    right = 0

  return (r, time, firstPerson) => {
    if (!r || r.fall || r.grind || r.skim || r.onDeck || r.hard >= 0.7 || !Number.isFinite(time)) {
      last = -Infinity
      return burst.fill(0)
    }
    if (time < last || time - last > 0.3) {
      start = -Infinity
      edge = height = 0
    }
    last = time
    const speed = Math.min(1, Math.max(0, (r.v - 8) / 12))
    const tilt = Math.abs(r.lean)
    const side = Math.sign(r.lean)
    if (tilt < 0.45 || side !== edge) edge = 0

    if (r.air > 0) height = Math.max(height, r.air)
    else {
      // A network sample may miss the peak of the landing impulse.
      const hit = Math.min(1, Math.max(r.shock || 0, height * 0.55))
      const landing = height > 0 && hit > 0.16
      const carve = !edge && tilt >= 0.68 && speed > 0.2 && (r.load ?? 1) > 0.35
      if (landing || carve) {
        start = time
        const power = landing ? 0.3 + 0.7 * hit : 0.75 * speed
        left = landing || side > 0 ? power : 0
        right = landing || side < 0 ? power : 0
        burst[3] = Math.floor(time * 120) % 997
      }
      if (carve) edge = side
      height = 0
    }
    const phase = (time - start) / 0.32
    if (phase >= 1) return burst.fill(0)
    const alpha = Math.min(1, phase * 8) * (1 - phase * phase) * (firstPerson ? 0.83 : 0.36)
    burst[0] = left * alpha
    burst[1] = right * alpha
    burst[2] = phase
    return burst
  }
}
