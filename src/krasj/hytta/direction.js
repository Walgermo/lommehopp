import { ROOF_CUT, ERUPT, APEX } from './chimney.js'
import { HZ } from './physics.js'
import { OBJECTS } from './layout.js'

const ease = (x) => {
  const u = Math.min(1, Math.max(0, x))
  return u * u * (3 - 2 * u)
}

// The edit follows simulation ticks, including when seeking a highlight.
// Physics never reads this clock. Slow motion only changes how much real
// time we spend showing a tick, so films and live scores stay identical.
export function direction() {
  return { kind: 'chase', side: 1, age: 0, cut: 0, pulse: -HZ, burst: -HZ, rate: 1 }
}

export function direct(shot, r, reduced = false, highlight = -1) {
  if (r.jumpAt < 0) return
  const { tick } = r
  if (r.chimneyAt) {
    const t = (tick - r.chimneyAt) / HZ
    shot.kind = t < ROOF_CUT ? 'firebox' : 'nordlys'
    shot.cut = r.chimneyAt
    shot.age = t
    const eruption = 0.49 + 0.51 * ease((Math.abs(t - ERUPT) - 0.1) / 0.4)
    const drift = 1 - 0.41 * ease((t - APEX + 0.48) / 0.46)
    shot.rate = reduced ? 1 : Math.min(eruption, drift)
    return
  }
  const focus = highlight < 0 ? 1 : (Math.abs(tick - highlight) / HZ - 0.34) / 0.38
  if (reduced) {
    // A requested slow replay still plays slowly with a steady rear lens.
    shot.rate = 0.28 + 0.72 * ease(focus)
    return
  }
  const age = (tick - shot.cut) / HZ
  function cut(kind) {
    shot.kind = kind
    shot.cut = tick
    shot.side = r.x > 0 ? -1 : 1
  }
  if (shot.kind === 'chase' && r.s >= 19) cut('impact')
  else if (shot.kind === 'impact' && age >= 0.44) cut('wide')
  else if (shot.kind === 'wide' && age > 0.45 && (r.finishAt || r.wallAt >= shot.cut || r.s > 45))
    cut('finish')
  shot.age = (tick - shot.cut) / HZ

  // One breath on entry, then let the chain accelerate. A direct hit on
  // a big target or a hard bank earns another beat. Don't slow every dish.
  if (tick === r.jumpAt) shot.pulse = tick + 0.21 * HZ
  // Allow the overhead shot to catch a high line hitting the light
  // even though it reaches the chain shortly after the entry beat.
  if (tick - shot.pulse > HZ * 0.44) {
    if (tick === r.wallAt && r.shock >= 0.8) shot.pulse = tick
    for (let i = r.events.length - 1; i >= 0 && r.events[i].tick === tick; i--) {
      const hit = r.events[i]
      const target = OBJECTS[hit.id]
      const landmark =
        target.kind === 'chandelier' || target.kind === 'television' || target.kind === 'juletre'
      if (
        hit.source < 0 &&
        (landmark || (tick - shot.pulse > HZ * 0.72 && (target.points >= 240 || hit.charged)))
      )
        shot.pulse = tick
    }
  }
  // At full speed the toy can travel a ski length in one tick.
  // Hold a short macro beat on the first solid contact or a new chain.
  const first = r.events.at(-1)
  if (
    tick === first?.tick &&
    tick - shot.burst > 0.7 * HZ &&
    ((first.combo > 0 && shot.burst < 0) || first.sweep || (first.source < 0 && first.charged))
  )
    shot.burst = tick
  const delta = (tick - shot.pulse) / HZ
  const ramp = delta < 0 ? -delta / 0.21 : (delta - 0.13) / 0.29
  const burst = ease(((tick - shot.burst) / HZ - 0.038) / 0.14)
  shot.rate = Math.min(0.105 + 0.895 * burst, 0.28 + 0.72 * ease(Math.min(ramp, focus)))
}

// At 0.105× a physics tick spans almost five 60 Hz frames. Keep the lens,
// skier and debris on one fractional clock, one tick behind the simulation.
// Reuse the presentation objects so instanced props keep their run cache.
export function motionFrames() {
  const pose = ['x', 's', 'y', 'pitch', 'yaw', 'roll', 'spin', 'lean', 'shock', 'speed']
  const previous = {},
    image = {},
    shot = {}
  const broken = new Uint8Array(OBJECTS.length)
  return {
    before(run, edit) {
      Object.assign(previous, run)
      broken.set(run.broken)
      previous.broken = broken
      Object.assign(shot, edit)
    },
    sample(run, fraction) {
      Object.assign(image, previous)
      for (const key of pose) image[key] += (run[key] - previous[key]) * fraction
      image.tick += fraction
      shot.age = (image.tick - shot.cut) / HZ
      return image
    },
    shot,
  }
}
