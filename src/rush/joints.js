// XYZ triples in centimetres relative to the rider's world anchor (x, y, -s).
export const jointNames = [
  'head',
  'neck',
  'belly',
  ...['L', 'R'].flatMap((side) =>
    ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle', 'tip', 'mount', 'heel'].map((name) => name + side),
  ),
]

// Replay and live interpolation use identical relative body coordinates.
// Never blend a detached ski into the next run's standing pose.
export function blendContact(out, a, b, t) {
  for (const k of ['yaw', 'roll', 'shock', 'load', 'snowRoll', 'sink', 'edgeDepth', 'throwL', 'throwR']) {
    if (a[k] != null && b[k] != null) out[k] = a[k] + (b[k] - a[k]) * t
  }
  if (b.skim) out.skim = out.s >= b.skim ? b.skim : undefined
  if (a.joints && b.joints) {
    out.joints = a.joints.map((v, i) => v + (b.joints[i] - v) * t)
    out.touch = t < 0.5 ? a.touch : b.touch
  }
}

// A finish packet can also contain several ticks of post-impact drift.
// Approach the measured contact point, retaining the last dry pose until
// the race clock crosses that instant, including on a fall.
export function sampleFinish(a, b, from, time) {
  const contact = b.finish / 1000
  if (time >= contact || from >= contact) return b
  const t = Math.max(0, (time - from) / (contact - from))
  return {
    ...a,
    x: a.x + ((b.finishX ?? b.x) - a.x) * t,
    s: a.s + ((b.finishS ?? b.s) - a.s) * t,
    y: a.y + (b.y - a.y) * t,
    air: a.air * (1 - t),
  }
}
