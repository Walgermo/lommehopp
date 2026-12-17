import { t as tr } from './i18n.js'
import { EDGE } from './jump.js'
import { METRE } from './physics.js'

export const cmToEdge = (s) => (EDGE - s) * METRE * 100
export const timingPhase = (cm) => (cm > 16 ? 'early' : cm < 5 ? 'late' : 'hit')
export function timingResult(trigger) {
  if (trigger === null) return tr('Uten sats')
  const cm = cmToEdge(trigger)
  const label = {
    early: tr('For tidlig'),
    hit: Math.abs(cm - 10) <= 1.5 ? tr('Perfekt sats') : tr('God sats'),
    late: tr('For sent'),
  }
  return label[timingPhase(cm)] + ' · ' + Math.round(cm) + ' cm'
}
