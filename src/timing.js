import { EDGE, HILL } from './jump.js'
import { clamp, METRE } from './physics.js'

// Expand the last 30 cm so the release window is readable on a phone.
// The movement, shaded range and aim mark use the same distance mapping.
export const cmToEdge = (s) => (EDGE - s) * METRE * 100
export const timingPhase = (cm) => (cm > 16 ? 'early' : cm < 5 ? 'late' : 'hit')
export function marker(cm, gate) {
  const length = cmToEdge((20 - gate) * HILL)
  return cm > 30 ? 0.52 * clamp((length - cm) / (length - 30)) : 1 - 0.48 * clamp(cm / 30)
}
export function timingResult(trigger) {
  if (trigger === null) return 'Uten sats'
  const cm = cmToEdge(trigger)
  const label = {
    early: 'For tidlig',
    hit: Math.abs(cm - 10) <= 1.5 ? 'Perfekt sats' : 'God sats',
    late: 'For sent',
  }
  return label[timingPhase(cm)] + ' · ' + Math.round(cm) + ' cm'
}
