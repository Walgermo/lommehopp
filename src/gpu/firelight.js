// A pair of independently breathing lobes drives flame shape, point-light
// centroid and wall bounce together. Sample in simulation seconds so a cut
// or a seek can recover the same lighting without integrating any state.
export function sampleFirelight(out, seconds, impulse, reduced) {
  if (reduced) return out.set(1, 1)
  const t = seconds
  const draft = 1 + 0.086 * Math.sin(7.7 * t) + 0.043 * Math.sin(13.1 * t) + 0.94 * impulse
  const roll = 0.15 * Math.sin(3.4 * t) + 0.075 * Math.sin(7.1 * t)
  return out.set(draft - roll + 0.05 * Math.sin(18.3 * t), draft + roll + 0.05 * Math.sin(23.9 * t))
}
