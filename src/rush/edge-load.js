// Visual only. Derive both responses from the same race clock, including
// network interpolation and replays. Steel takes load before the knees.
export function edgeLoad(r, time, delay = 0) {
  if (r.air || r.skim || r.finish != null || r.fall || r.grind || r.onDeck || r.support?.deck) return 0
  const pace = Math.min(1, r.v / 28)
  const turn = r.lean * r.lean * pace
  const event = r.event
  if (event?.kind !== 'gate' && event?.kind !== 'glade') return turn
  const age = time - event.time - delay
  if (age <= 0 || age >= 0.36) return turn
  // Quick compression and a longer, controlled release. The gate impulse
  // blends with the held edge so a fast carve still responds to a boost.
  const phase = age < 0.09 ? age / 0.09 : (0.36 - age) / 0.27
  return turn + (2.5 - 0.55 * turn) * phase * phase * (3 - 2 * phase)
}
