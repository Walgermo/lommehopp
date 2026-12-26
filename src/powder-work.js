import { METRE, clamp } from './physics.js'

// See docs/snow.md for the measured reference and model assumptions.
// Use geometric similarity for mass and running width. The rendered ski
// and its track are deliberately exaggerated on the miniature.
const scale = 0.15 / 1.77
export const skierKg = 80.3 * scale ** 3
export const runningWidth = 0.110 * scale / METRE

// deep is a terrain proxy for powder, not a measurement of density.
export function snowDensity(f) {
  const loose = 100 - 32 * clamp(f.deep)
  return loose + (300 - loose) * clamp(f.hard)
}

export function powderSpeed(f, resistance) {
  const depth = f.throwL + f.throwR
  if (!(depth > 0 && resistance > 0 && f.load > 0 && f.sink > 0) || f.air > 0) return 0
  // Per unit of travel: dm/M = rho * swept cross section * unit^3 / M.
  // Approximate the share of plough work available for ejection by the
  // displaced fraction. The rest is lost to compaction. Distance cancels
  // between work and mass, so this bound is independent of frame rate.
  const massRatio = snowDensity(f) * METRE ** 3 * runningWidth * depth / skierKg
  const displaced = clamp(depth / (2 * f.sink))
  const work = 9.81 * f.load * resistance * displaced
  return Math.min(Math.hypot(f.vx, f.v, f.vy), Math.sqrt(2 * work / massRatio))
}
