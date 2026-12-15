// A sideways graze carries less impact energy than a head-on stop.
// This describes the contact, not any medical estimate of injury.
export function reaction(r, contact) {
  if (!contact) return null
  const hit = Math.max(0, contact.impact)
  const speed = contact.speed
  const amount = r.jump ? hit + Math.min(6, Math.abs(r.error) * 8) : hit + 0.12 * speed
  const level = amount < 6 ? 0 : amount < 14 ? 1 : 2
  const variant = ((r.tick + Math.round(Math.abs(r.x) * 8)) % 2) + 1
  return {
    level,
    voice: ['puff', 'cry', 'yell'][level] + variant,
    force: Math.min(1, 0.18 + amount / 22),
    pan: Math.max(-0.66, Math.min(0.66, -contact.normal.x * 0.61)),
    surface: contact.hit?.[2] ?? 'snow',
    separate: contact.separate,
  }
}
