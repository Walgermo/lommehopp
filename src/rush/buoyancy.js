import { waveHeight } from './waves.js'

// Nine probes fit a plane over the footprint, as in Any Water's live
// camera study. Double the central weights to suppress short crests.
// Coordinates and time alone determine each sample, including on replay.
export function waterline(x, s, yaw, reach, beam, time, riders) {
  const dx = Math.sin(yaw),
    ds = Math.cos(yaw)
  let lift = 0,
    pitch = 0,
    roll = 0
  for (let i = -1; i <= 1; i++) {
    for (let j = -1; j <= 1; j++) {
      const px = x - i * reach * dx + j * beam * ds
      const ps = s + i * reach * ds + j * beam * dx
      const h = waveHeight(px, ps, time, riders) * (i ? 1 : 2) * (j ? 1 : 2)
      lift += h
      pitch += i * h
      roll += j * h
    }
  }
  return {
    height: lift / 16,
    pitch: Math.atan2(pitch, 8 * reach),
    roll: Math.atan2(roll, 8 * beam),
  }
}

// Negative buoyancy with linear drag. Entry momentum decays while the
// metal ski keeps sinking at terminal speed. No frame history on replay.
export function skiDepth(age, power) {
  const t = Math.max(0, age)
  return 1.15 * t + (0.27 + 0.5 * power) * (1 - Math.exp(-4 * t))
}
