import { clamp, HZ } from './physics.js'
import { skiCurvature } from './ski-motion.js'

const duration = 0.32
const speedFactor = (v) => clamp((v - 8) / 12)

function loadedEdge(r, held) {
  const side = Math.sign(r.lean)
  const tilt = Math.abs(r.lean)
  if (side === held && tilt >= 0.45) return held
  return !r.air && tilt >= 0.64 && r.v > 6 && (r.load ?? 1) > 0.25 ? side : 0
}

// The replay frame already contains the position, load, impulse and surface.
// Mark crossings here once, before any camera, particles or sound consume them.
export function recordSnowFrame(r, previous, windTime) {
  const held = previous?.snowEdge ?? 0
  const snowEdge = loadedEdge(r, held)
  const landing = previous?.air > 0 && r.air === 0
  const snowContact = landing ? 'landing' : snowEdge && snowEdge !== held ? 'carve' : null
  const curvature = skiCurvature(r.support?.gaps)
  return { ...r, support: null, curvature, windTime, snowEdge, snowContact }
}

function sample(burst, age, firstPerson, left, right, seed) {
  const phase = age / duration
  if (phase < 0 || phase >= 1) return burst.fill(0)
  const alpha = Math.min(1, phase * 8) * (1 - phase * phase) * (firstPerson ? 0.83 : 0.36)
  burst[0] = left * alpha
  burst[1] = right * alpha
  burst[2] = phase
  burst[3] = seed % 997
  return burst
}

function recordedBurst(burst, frames, tick, firstPerson) {
  // A seek costs at most 39 frames, even after a long downhill run.
  for (let i = tick - 1; i >= Math.max(0, tick - Math.ceil(duration * HZ)); i--) {
    const r = frames[i]
    if (!r || r.hard >= 0.7) break
    if (!r.snowContact) continue
    const landing = r.snowContact === 'landing'
    const speed = speedFactor(r.v)
    if (landing ? r.shock <= 0.16 : speed <= 0.2) continue
    const power = landing ? 0.3 + 0.7 * clamp(r.shock) : 0.75 * speed
    const left = landing || r.snowEdge > 0 ? power : 0
    const right = landing || r.snowEdge < 0 ? power : 0
    return sample(burst, (tick - i - 1) / HZ, firstPerson, left, right, i + 1)
  }
  return burst.fill(0)
}

export function makeEdgeSpray() {
  const burst = new Float32Array(4) // left, right, phase, grain offset
  let last = -Infinity,
    start = -Infinity,
    edge = 0,
    height = 0,
    left = 0,
    right = 0

  return (r, time, firstPerson, frames) => {
    if (!r || r.fall || r.grind || r.skim || r.onDeck || r.hard >= 0.7 || !Number.isFinite(time)) {
      last = -Infinity
      return burst.fill(0)
    }
    if (frames) return recordedBurst(burst, frames, r.tick, firstPerson)

    // Fjordrush only provides network snapshots. Infer missing landing
    // impulses from the observed flight and reset after discontinuities.
    if (time < last || time - last > 0.3) {
      start = -Infinity
      edge = height = 0
    }
    last = time
    const speed = speedFactor(r.v)
    const tilt = Math.abs(r.lean)
    const side = Math.sign(r.lean)
    if (tilt < 0.45 || side !== edge) edge = 0

    if (r.air > 0) height = Math.max(height, r.air)
    else {
      const hit = clamp(Math.max(r.shock || 0, height * 0.55))
      const landing = height > 0 && hit > 0.16
      const carve = !edge && tilt >= 0.68 && speed > 0.2 && (r.load ?? 1) > 0.35
      if (landing || carve) {
        start = time
        const power = landing ? 0.3 + 0.7 * hit : 0.75 * speed
        left = landing || side > 0 ? power : 0
        right = landing || side < 0 ? power : 0
      }
      if (carve) edge = side
      height = 0
    }
    return sample(burst, time - start, firstPerson, left, right, Math.floor(start * HZ))
  }
}
