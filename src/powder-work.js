import { METRE, clamp } from './physics.js'

// Calibration assumptions for the scale model, not measured material data.
// Resistance is the plough component of friction, already integrated by
// physics.js using the previous bed and this step's normal impulse.
const toyKg = 0.12
const powderKgPerM3 = 100

export function powderSpeed(f, resistance, width) {
  const depth = f.throwL + f.throwR
  if (!(depth > 0 && resistance > 0 && f.load > 0 && f.sink > 0) || f.air > 0) return 0
  // Per unit of travel: dm/M = rho * swept cross section * unit^3 / M.
  // Approximate the share of plough work available for ejection by the
  // displaced fraction. The rest is lost to compaction. Distance cancels
  // between work and mass, so this bound is independent of frame rate.
  const massRatio = powderKgPerM3 * METRE ** 3 * width * depth / toyKg
  const displaced = clamp(depth / (2 * f.sink))
  const work = 9.81 * f.load * resistance * displaced
  return Math.min(Math.hypot(f.vx, f.v, f.vy), Math.sqrt(2 * work / massRatio))
}
