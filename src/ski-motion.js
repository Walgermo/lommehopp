// Visual travel only. The race packet already carries shock and load, and
// solo replays can also use the six running-surface samples and contact tick.
const saturate = (x) => Math.max(0, Math.min(1, x))

export function compression(r) {
  if (r.air || r.skim || r.finish != null || r.fall || r.dropTilt != null || r.grind || r.onDeck || r.support?.deck) return 0
  const pressure = saturate(((r.load ?? 1) - 1) / 3)
  const edge = Math.abs(r.lean || 0)
  return saturate((r.shock ?? 0) + pressure * 0.23 + edge * 0.21)
}

export function landingStroke(peak, elapsed) {
  // Peak just after contact, then return smoothly over ~1/4 second.
  const phase = Math.max(0, elapsed) / 0.061
  return peak * phase * Math.exp(1 - phase)
}

export function skiCurvature(g) {
  if (!g) return 0
  // In a hollow both ends carry the load. On a crest let the ski relax
  // toward the snow, with the displacement limited by the measured gap.
  return (g[2] + g[3]) * 0.5 - (g[0] + g[1] + g[4] + g[5]) * 0.25
}

export function skiLoad(r, stroke) {
  if (r.air || r.skim || r.finish != null || r.fall || r.support?.deck) return 0
  const gap = r.curvature ?? skiCurvature(r.support?.gaps)
  return Math.max(-0.25, Math.min(1, stroke + gap * 9))
}

// Quadratic deflection beyond the bindings, shared by the lacquer and
// the steel rim. The long shovel can move up to .04 local ski units.
export const FLEX = 0.036
export const BINDING = 0.53
export function skiLift(z) {
  return FLEX * Math.max(0, Math.abs(z) - BINDING) ** 2
}

export function landingPitch(pitch, incline, error, elapsed) {
  if (elapsed == null) return pitch
  // Successful landings store the corrected pitch plus the actual error.
  const t = saturate(elapsed / 0.09)
  return incline + error * (1 - t * t * (3 - 2 * t))
}

export function landingClearance(pitch, incline) {
  // A rotation through the slope normal becomes a vertical separation in
  // world space. The upturned shovel contacts earlier than its extreme tip.
  const offset = Math.sin(pitch - incline) / Math.cos(incline)
  return Math.max(1.06 * offset, -1.33 * offset)
}
