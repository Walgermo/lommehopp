import { HZ } from './physics.js'

function ease(value) {
  const x = Math.min(1, Math.max(0, value))
  return x * x * (3 - 2 * x)
}

// Presentation history is rebuilt by advance(), including during a reverse
// seek. A ramp can launch the ski without a jump button. Ignore snow chatter.
export function trackFlight(r) {
  if (!r.launched && (r.jumpAt >= 0 || r.kickAt >= 0 || r.air > 0.06)) r.launched = true
  if (r.tick === r.impactAt && (r.burstAt == null || r.tick - r.burstAt > HZ * 0.72)) {
    r.burstAt = r.tick
    r.burstSide = -r.side
  }
}

// No return to real time once airborne, including the gaps between hits.
// The village has no stop before the finish. Keep steering readable there.
export function crashRate(r, reduced) {
  const base = r.launched ? 0.4 : 1
  if (reduced) return r.launched || r.tick - r.impactAt < HZ * 0.55 ? 0.5 : 1
  const age = (r.tick - r.impactAt) / HZ
  if (age >= 0.62) return base
  const burst = (r.tick - r.burstAt) / HZ
  const contact = 0.115 + 0.185 * ease((burst - 0.035) / 0.15)
  return contact + (base - contact) * ease((age - 0.26) / 0.36)
}

export function sweep(r) {
  if (r.burstAt == null) return 0
  const age = (r.tick - r.burstAt) / HZ
  return ease(age / 0.16) * (1 - ease((age - 0.22) / 0.48))
}
