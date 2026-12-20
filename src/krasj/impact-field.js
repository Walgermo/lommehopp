// The event log is ordered and shared with the interpolated frame, which can
// be one tick behind it. Feather both ends so a batch of hits can't snap the
// camera. Recompute from the short tail to match replays and backwards seeks.
export function impactField() {
  return { weight: 0, x: 0, s: 0 }
}

function ease(x) {
  return x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x)
}

export function recentImpacts(r, hz, field) {
  let weight = 0,
    x = 0,
    s = 0
  for (let i = r.events.length - 1; i >= 0; i--) {
    const hit = r.events[i]
    const dt = (r.tick - hit.tick) / hz
    if (dt >= 0.94) break
    const w = ease(dt / 0.22) * (1 - ease((dt - 0.34) / 0.6))
    weight += w
    x += hit.x * w
    s += hit.s * w
  }
  field.weight = weight
  field.x = weight ? x / weight : r.x
  field.s = weight ? s / weight : r.s
  return field
}
