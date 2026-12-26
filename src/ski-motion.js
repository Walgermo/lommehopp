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

// The simulation takes its bank from slopeX. After steering, the ski spans
// (cos(yaw), -sin(yaw)) in (x, downhill). Rotate the snow normal into
// that frame, then remove the bank already included in the ride pose.
// Limit the adjustment to the rig's full lean on steep faces. Blend out
// over roughly a half ski of clearance so short hops stay continuous.
export function traverseRoll(yaw, pitch, air, slopeX, slopeS, release = 0) {
  if (air >= 1.1 || release >= 0.12) return 0
  const across = slopeX * Math.cos(yaw) - slopeS * Math.sin(yaw)
  const local = Math.atan(across * Math.cos(pitch))
  const correction = Math.max(-0.38, Math.min(0.38, local - Math.atan(slopeX)))
  return correction * (1 - smooth(air / 1.1)) * (1 - smooth(release / 0.12))
}

// Extra depth in course units, shared by the ski and the furrow. Resolve
// softness once at contact so crossing a drift cannot cause a second dip.
// The short flight gate rejects chatter. A crust or a deck will not yield.
export function powderImpact(hit, flight = 0) {
  if (!hit.sink || !hit.deep || flight <= 0.5 || hit.jump || hit.grind || hit.onDeck || hit.skim || hit.support?.deck) return 0
  const snow = smooth(hit.deep / 0.16) * (0.45 + 0.55 * hit.deep) * (1 - hit.hard)
  return snow * hit.shock * smooth((flight - 0.5) / 2)
}

export function powderPlunge(hit, elapsed, flight = 0) {
  if (elapsed <= 0 || elapsed >= 0.38) return 0
  const load = powderImpact(hit, flight)
  return landingStroke(0.18 * load, elapsed * 0.9) * (1 - smooth((elapsed - 0.22) / 0.16))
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

// Give the ski a moment to clear the table, then settle into flight by
// half a simulated second. Anticipate touchdown with the existing approach
// cue. The height gate also covers a shallow, nearly parallel descent.
export function jumpGlide(seconds, air, approach) {
  return smooth((seconds - 0.05) / 0.45) * smooth(air) * (1 - approach)
}

// The boots share a single fixed binding, so the skier balances with the
// arms. A clean landing earns a held, symmetrical finish. A missed pitch
// gets a shorter counter-swing towards the unloaded end of the board.
export function jumpSettle(motion, age, landing, error) {
  const clean = smooth((landing - 4) / 5)
  const hold = smooth((age - 0.035) / 0.19) * (1 - smooth((age - 0.24 - 0.17 * clean) / 0.42))
  const catchArm = (1 - clean) * smooth(age / 0.095) * (1 - smooth((age - 0.11) / 0.24))
  const pose = motion ?? landingMotion(0, 0)
  pose.shoulders += hold * (0.32 + clean * 0.76)
  pose.spread = hold * (0.38 + clean * 0.86) + catchArm * 0.44
  pose.correct = catchArm * Math.max(-1, Math.min(1, error / 0.12))
  return pose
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

// The edge reaches the snow before the binding does. Match the grounded
// pitch progressively over the last two end clearances. Keep the player's
// residual trim and the actual pitch used by scoring and obstacle contacts.
export function approachPitch(r, slopeX, slopeS) {
  if (!(r.air > 0 && r.air < 1.8 && r.flight > 0.5) || r.rockTap) return 0
  const closing = slopeX * r.vx + slopeS * r.v - r.vy
  if (!(closing > 0)) return 0
  const incline = Math.atan(slopeX * Math.sin(r.yaw) + slopeS * Math.cos(r.yaw))
  const range = Math.min(1.8, 2 * landingClearance(r.pitch, incline))
  if (r.air >= range) return 0
  const blend = smooth(closing / 1.5) * smooth((r.flight - 0.5) / 1.5) * (1 - smooth(r.air / range))
  // At contact physics retains 84% of the old pitch error. The grounded
  // renderer retains 16% of that. Never let trim drive the low end deeper.
  const error = incline - r.pitch
  const correction = (1 - 0.84 * 0.16) * error + 0.19 * r.trim
  return Number.isFinite(correction) && error * correction > 0 ? blend * correction : 0
}

// A 12 cm toy with a steel running surface has almost no mass to hold it down.
// On packed snow it hops by fractions of a millimetre, far quicker than the
// ride itself, and the stiff rivets let the body answer a moment later. Two
// incommensurate rates never settle into a visible loop, and both stay below
// a third of a 60 Hz display so they read as rattle, not flicker. A function
// of course time alone: replays and paused frames show the same pose.
export function rattle(seconds, speed, soft = 0) {
  const strength = saturate((speed - 1.5) / 9) * (1 - 0.8 * saturate(soft * 9))
  const a = Math.sin(seconds * 71),
    b = Math.sin(seconds * 113 + 1.3)
  return {
    lift: strength * 0.007 * (1 + 0.6 * a + 0.4 * b),
    pitch: strength * 0.0045 * b,
    roll: strength * 0.0075 * (0.6 * a - 0.4 * b),
    body: strength * 0.045 * (0.7 * Math.sin(seconds * 71 - 0.9) + 0.3 * Math.sin(seconds * 113)),
  }
}
