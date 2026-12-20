// Time in simulation seconds from crossing the firebox. Keep the roof
// cut, the particle trail and the sound cues aligned even after seeking.
export const ROOF_CUT = 0.76
export const ERUPT = 1.14
export const APEX = 2.8
export const FINALE = 3.22
export const CHIMNEY_BONUS = 5000

// A short lateral kick clears the flue. Gravity bends the flight into
// a floating apex, then the skier starts to fall as the film ends.
export function chimneyPosition(t, out) {
  const u = Math.max(-0.045, t - ERUPT)
  const ray = Math.max(0, u)
  return out.set(6.73 + ray * 1.58, 11.05 + u * (9.96 - 3 * u), -20.52 - ray * 2.2)
}
