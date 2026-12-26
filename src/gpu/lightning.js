import { abs, fract, max, smoothstep, vec3 } from 'three/tsl'

// An opt-in long-exposure sky. Static even in replays and reduced motion:
// no clock, random frame state, auto-exposure pulse or full-screen flash.
export function lightningEnabled(search) {
  const query = new URLSearchParams(search)
  return query.get('lyn') === '1' && query.get('vaer') === 'skyet' && !query.has('natt') && !query.has('dag')
}

// Fold a continuous broken line at three scales. Keep the tip anchored to
// the parent when a fork begins and filter the core by the sky pixel angle.
function bend(y) {
  const zig = (rate) => abs(fract(y.mul(rate)).sub(0.5)).sub(0.5)
  return zig(17).mul(0.064).sub(zig(47).mul(0.023)).add(zig(139).mul(0.009))
}

export function lightning(d, px, color) {
  // The chase looks down -Z, the park looks across -X. Fix both bearings
  // in world space so the forks never follow the camera during a turn.
  const x = max(d.x, d.z).sub(0.10)
  const y = d.y
  const cloud = smoothstep(0.255, 0.355, y).oneMinus().mul(smoothstep(0.038, 0.104, y))
  const line = x.add(y.sub(0.16).mul(0.39)).add(bend(y))
  const width = max(px, 0.001)
  const edge = (delta) => smoothstep(0, width.mul(1.4), abs(delta)).oneMinus()
  const branch = (h, slope, reach) => {
    const dy = y.negate().add(h)
    const fork = line.add(dy.mul(slope)).add(bend(dy).mul(0.65))
    return edge(fork).mul(smoothstep(0, reach, dy).oneMinus()).mul(dy.greaterThan(0).select(1, 0))
  }
  const forks = max(branch(0.213, 1.45, 0.121), branch(0.188, -1.25, 0.092))
  const core = edge(line).add(forks.mul(0.61))
  const glow = smoothstep(0, 0.027, abs(line)).oneMinus()
  return color.add(vec3(0.66, 0.81, 1).mul(core.mul(1.85).add(glow.mul(0.34))).mul(cloud))
}
