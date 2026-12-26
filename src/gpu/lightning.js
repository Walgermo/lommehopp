import { abs, dFdy, fract, max, mix, smoothstep, vec3 } from 'three/tsl'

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
  return zig(17).mul(0.051).sub(zig(47).mul(0.017)).add(zig(139).mul(0.006))
}

export function lightning(d, px, color, cover) {
  // The chase looks down -Z, the park looks across -X. Fix both bearings
  // in world space so the forks never follow the camera during a turn.
  const x = max(d.x, d.z).sub(0.10)
  const y = d.y
  const cloud = smoothstep(0.255, 0.355, y).oneMinus().mul(smoothstep(0.038, 0.104, y))
  const line = x.add(y.sub(0.16).mul(0.39)).add(bend(y))
  // Reuse the existing cloud field for a dark ragged shelf above a pale horizon.
  const bank = smoothstep(0.025, 0.215, y.add(cover.sub(0.5).mul(0.16)))
  const shade = mix(vec3(1), vec3(0.20, 0.26, 0.36), bank)
  const storm = color.mul(shade)
  const width = max(px, 0.0014)
  // The steeper segments can move several pixels sideways per scanline.
  // Widen their footprint to keep the core continuous at low resolution.
  const edge = (delta, radius) => {
    const footprint = abs(dFdy(delta)).mul(0.65).add(width)
    return smoothstep(0, footprint.add(width.mul(radius)), abs(delta)).oneMinus()
  }
  const branch = (h, slope, reach) => {
    const dy = y.negate().add(h)
    const fork = line.add(dy.mul(slope)).add(bend(dy).mul(0.65))
    const taper = smoothstep(0, reach, dy).oneMinus()
    return edge(fork, taper).mul(taper).mul(dy.greaterThan(0).select(1, 0))
  }
  const forks = max(branch(0.213, 1.45, 0.121), branch(0.188, -1.25, 0.092))
  const core = edge(line, 1.45).add(forks.mul(0.79))
  const glow = smoothstep(0, 0.041, abs(line)).oneMinus()
  const halo = vec3(0.39, 0.59, 1).mul(glow.mul(0.51))
  return storm.add(vec3(0.75, 0.86, 1).mul(core.mul(2.35)).add(halo).mul(cloud))
}
