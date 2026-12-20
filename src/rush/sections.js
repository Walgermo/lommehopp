// Distances in shared ski units, phase in radians. The room, course map and cameras
// all use the same layout and race clock. No client timers or random resets.
export function raceSections(line, phase, direction, pattern = 0) {
  const sections = []
  function add(kind, s, offset, width) {
    const side = Math.sign(offset) * direction
    sections.push({ kind, s, x: line(s) + direction * offset, width, side, phase: phase + s * 0.07 })
  }
  // A first taste of speed, then progressively shorter decisions. The
  // sheltered line stays open, with room outside every moving obstacle.
  add('gate', 70, 0, 7)
  add('buoys', 191, 0, 4.8)
  // Feed a rail at speed or dodge a roller before committing to it.
  // Keep both forks open and the picnic clear of the moving arms.
  add('gate', pattern & 32 ? 264 : 281, 0, 4.6)
  add('spinner', 378, 3.8, 4.6)
  const gateAfterRail = pattern & 8
  add(gateAfterRail ? 'spinner' : 'gate', 494, gateAfterRail ? -3.8 : 0, 4.5)
  add(gateAfterRail ? 'gate' : 'spinner', pattern & 64 ? 607 : 591, gateAfterRail ? 0 : -3.8, 4.6)
  add('buoys', 694, 0, 4.6)
  const lateBoost = pattern & 16
  add(lateBoost ? 'spinner' : 'gate', 783, lateBoost ? 3.8 : 0, 4.1)
  add(lateBoost ? 'gate' : 'spinner', 861, lateBoost ? 0 : 3.8, 4.6)
  add('gate', pattern & 128 ? 964 : 942, 0, 4)
  return sections
}

export const buoyRadius = 1.32
export const hubRadius = 1.04
export const armRadius = 0.48
export const buoyOffset = (o, time) => 2.35 * Math.sin(o.phase + 1.68 * time)
export const armAngle = (o, time) => o.phase + o.side * 1.88 * time

// One contact per feature, including after a recovery above the gate.
// The widest step at racing speed is smaller than an arm's diameter.
export function passSection(r, course, beforeS, time) {
  const sections = course.sections
  if (!sections) return
  let i = r.nextSection ?? 0
  while (i < sections.length && beforeS > sections[i].s + 6) i++
  r.nextSection = i
  const o = sections[i]
  if (!o || r.s < o.s - 6) return
  const dx = r.x - o.x,
    ds = r.s - o.s
  if (o.kind === 'gate') {
    if (ds < 0 || beforeS >= o.s) return
    r.nextSection++
    if (Math.abs(dx) > o.width || r.air > 4) return
    // Carry the current trajectory through the gate, even off a lip.
    if (!boost(r, 54)) return
  } else {
    let push
    if (o.kind === 'buoys') {
      const local = dx - buoyOffset(o, time)
      const delta = local - (local < 0 ? -o.width : o.width)
      if (r.air > 3.25 || Math.hypot(delta, ds) > buoyRadius + 0.26) return
      push = Math.sign(delta || -local)
    } else {
      const angle = armAngle(o, time)
      const ax = Math.cos(angle),
        as = Math.sin(angle)
      const reach = Math.max(-o.width, Math.min(o.width, dx * ax + ds * as))
      const hub = Math.hypot(dx, ds) <= hubRadius + 0.26 && r.air <= 2.6
      if (!hub && (r.air > 1.3 || Math.hypot(dx - reach * ax, ds - reach * as) > armRadius + 0.26)) return
      push = Math.sign(dx || -o.side)
    }
    r.nextSection++
    r.v *= 0.86
    r.vx = r.vx * 0.65 + push * 4.5
    if (!r.air) r.vy = r.support.hx * r.vx + r.support.hs * r.v
    r.shock = Math.max(r.shock, 0.58)
  }
  r.event = { kind: o.kind, time }
}

function boost(r, ceiling, limit = 1.2) {
  const factor = Math.min(limit, ceiling / Math.hypot(r.v, r.vx, r.vy))
  if (factor <= 1) return false
  r.v *= factor
  r.vx *= factor
  r.vy *= factor
  return true
}

// Require continuous passage between the trees. Cutting in from the side
// or jumping over the last lights cannot collect the exit boost.
export function passGlade(r, course, beforeS, time) {
  if (!course.glades) return
  for (const g of course.glades) {
    if (r.lastGlade >= g.s || r.s < g.entry || beforeS >= g.exit) continue
    if (Math.abs(r.x - g.x) > 4.5 || r.air > 2 || r.fall) {
      r.glade = null
      return
    }
    if (beforeS < g.entry) r.glade = g.s
    if (r.glade === g.s && r.s >= g.exit) {
      r.glade = null
      r.lastGlade = g.s
      if (boost(r, 60, 1.32)) r.event = { kind: 'glade', time }
    }
  }
}
