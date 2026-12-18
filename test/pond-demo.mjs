import { GATES, SWEET } from '../src/pond/physics.js'

// Drives the same four buttons as a live run. Also useful for recording a
// full five-gate input stream to exercise playback and server verification.
export function demoMask(r) {
  if (r.phase === 'snow') return 1
  if (r.phase !== 'water') return 0
  const gate = GATES[r.results.length]
  const dx = (gate?.x ?? 0) - r.x - r.vx * 0.16
  const steer = dx > 0.18 ? 8 : dx < -0.18 ? 4 : 0
  return steer | (r.target - r.trim > SWEET / 2 ? 2 : 0)
}
