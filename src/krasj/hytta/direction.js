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
  return { kind: 'chase', side: 1, age: 0, cut: 0, impact: 0, burst: 0, rate: 1 }
}

export function direct(shot, r, reduced = false, highlight = -1) {
  if (r.jumpAt < 0) return
  const { tick } = r
  // A side line can clip the snowman or glass before entering the room.
  // A clean flight can clear the table entirely. Never slow on distance.
  if (!shot.impact && (r.events.length || r.wallAt > 0 || r.landAt > 0 || r.chimneyAt)) {
    shot.impact = shot.burst = tick
    shot.side = r.x > 0 ? -1 : 1
  }
  const focus = highlight < 0 ? 1 : ease((Math.abs(tick - highlight) / HZ - 0.34) / 0.38)
  if (shot.impact) {
    // Ease out of the first macro beat into sustained slow motion. Hold the
    // rate steady for reduced motion, with no shake, orbit or speed ramps.
    if (!reduced && tick - shot.burst > 0.65 * HZ) {
      if (tick === r.wallAt && r.shock >= 0.8) shot.burst = tick
      for (let i = r.events.length - 1; i >= 0 && r.events[i].tick === tick; i--) {
        const hit = r.events[i]
        if (hit.sweep || (hit.source < 0 && hit.charged && OBJECTS[hit.id].points >= 240)) shot.burst = tick
      }
    }
    const burst = ease(((tick - shot.burst) / HZ - 0.038) / 0.14)
    const settle = r.finishAt ? ease((tick - r.finishAt) / HZ / 0.52) : 0
    const rate = 0.105 + (0.26 + 0.135 * settle) * burst
    shot.rate = Math.min(reduced ? 0.5 : rate, 0.22 + 0.78 * focus)
  } else if (highlight >= 0) shot.rate = 0.28 + 0.72 * focus
  if (r.chimneyAt) {
    const t = (tick - r.chimneyAt) / HZ
    shot.kind = t < ROOF_CUT ? 'firebox' : 'nordlys'
    shot.cut = r.chimneyAt
    shot.age = t
    if (!reduced) {
      const eruption = 0.26 + 0.24 * ease((Math.abs(t - ERUPT) - 0.08) / 0.34)
      const drift = 0.5 - 0.14 * ease((t - APEX + 0.48) / 0.46)
      shot.rate = Math.min(shot.rate, eruption, drift)
    }
    return
  }
  if (reduced || !shot.impact || r.s < 18.6) return
  if (!shot.cut) shot.cut = tick
  shot.age = (tick - shot.cut) / HZ
  shot.kind = r.finishAt || r.wallAt >= shot.cut || r.s > 45 ? 'finish' : shot.age < 0.44 ? 'impact' : 'wide'
}

// At 0.105× a physics tick spans almost five 60 Hz frames. Keep the lens,
// skier and debris on one fractional clock, one tick behind the simulation.
// Reuse the presentation objects so instanced props keep their run cache.
export function motionFrames() {
  const pose = ['x', 's', 'y', 'pitch', 'yaw', 'roll', 'spin', 'lean', 'shock', 'speed', 'v', 'vx']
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
