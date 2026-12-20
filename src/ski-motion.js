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

function smooth(x) {
  const t = saturate(x)
  return t * t * (3 - 2 * t)
}

// Sample the approach from clearance and closing speed relative to the
// landing slope. Falling downhill in parallel with the snow is still flight.
// On the scored tick, hand off to the simulation clock, also on replay seeks.
export function landingMotion(air, closing, age = Infinity, weight = 1, turn = 0) {
  const descending = air ? smooth(closing / 1.5) : 1
  const until = air ? air / Math.max(1, closing) : 0
  const elapsed = air ? 0 : age
  function cue(start, full, release) {
    return weight * descending * smooth((start - until) / (start - full)) * (1 - smooth(elapsed / release))
  }
  return {
    gaze: cue(0.58, 0.34, 0.23),
    shoulders: cue(0.4, 0.15, 0.16),
    knees: 0.34 * cue(0.23, 0.025, 0.095),
    camera: cue(0.78, 0.12, 0.39),
    turn,
  }
}

// The tip and tail take the load before the knees bottom out. Keep the
// unloaded edge at its scored position at t=0, even on hard landings.
export function landingFlex(peak, age, resting = 0, weight = 1) {
  const impact = saturate(landingStroke(peak, age * 2.25) * 1.26)
  return resting + (impact - resting) * weight * (1 - smooth((age - 0.1) / 0.3))
}

// Release at the lip with a single damped rebound. Positive displacement
// lifts the ends, so near the lip a low jump cannot push them through snow.
export function takeoffFlex(seconds, load) {
  if (seconds >= 0.24) return 0
  return load * Math.sin(seconds * (Math.PI / 0.12)) * (1 - seconds / 0.24) ** 2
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
