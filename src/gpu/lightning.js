import { Vector2 } from 'three/webgpu'
import { abs, dFdy, float, fract, max, mix, smoothstep, uniform, vec3 } from 'three/tsl'

export function lightningEnabled(search) {
  const query = new URLSearchParams(search)
  return query.get('lyn') === '1' && query.get('vaer') === 'skyet' && !query.has('natt') && !query.has('dag')
}

// Use simulation time for replay and pause. The two distant forks appear
// separately, changing direction only while the entire strike is invisible.
export function stormAt(seconds, reduced, out = new Vector2()) {
  if (reduced) return out.set(1, 1)
  const t = seconds % 19
  const second = t >= 8
  const age = second ? t - 11.5 : t - 3.15
  const fade = Math.min(1, Math.abs(age) / (age < 0 ? 0.92 : 1.85))
  return out.set(1 - fade * fade * (3 - 2 * fade), second ? -1 : 1)
}

export function stormUniform(seconds) {
  const motion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')
  return uniform(new Vector2()).onRenderUpdate((_, node) => stormAt(seconds.value, motion?.matches, node.value))
}

// Linear interpolation between irregular offsets keeps each channel continuous.
// At the origin the offset is zero, so small branches meet their parent.
function bend(y) {
  const offset = (x) => fract(x.mul(x.mul(0.137).add(0.31)))
  const noise = (rate) => {
    const u = y.mul(rate)
    const i = u.floor()
    return mix(offset(i), offset(i.add(1)), fract(u))
  }
  return noise(19).mul(0.027).sub(noise(53).mul(0.018)).add(noise(157).mul(0.007))
}

function bearing(d, storm) {
  // Park and chase cameras face -X and -Z respectively.
  // Both bearings stay inside the narrow portrait chase view.
  return max(d.x, d.z).sub(float(0.265).sub(storm.y.mul(0.12)))
}

export function stormSnow(d, storm, snow) {
  const spill = smoothstep(0, 0.24, abs(bearing(d, storm))).oneMinus()
  const crest = smoothstep(0.01, 0.14, d.y).mul(snow)
  return vec3(0.10, 0.15, 0.22).mul(crest).mul(spill).mul(storm.x)
}

export function lightning(d, px, color, cover, storm) {
  const y = d.y
  const cloud = smoothstep(0.255, 0.355, y).oneMinus().mul(smoothstep(0.038, 0.104, y))
  const x = bearing(d, storm).mul(storm.y)
  const line = x.add(y.sub(0.16).mul(0.17)).add(bend(y))
  const bank = smoothstep(0.025, 0.215, y.add(cover.sub(0.5).mul(0.16)))
  const shade = mix(vec3(1), vec3(0.20, 0.26, 0.36), bank)
  const width = max(px, 0.0014)
  const edge = (delta, radius) => {
    const footprint = abs(dFdy(delta)).mul(0.65).add(width)
    return smoothstep(0, footprint.add(width.mul(radius)), abs(delta)).oneMinus()
  }
  const branch = (h, slope, reach) => {
    const dy = float(h).sub(y)
    const fork = line.add(dy.mul(slope)).add(bend(dy.mul(1.26)).mul(0.63))
    const taper = smoothstep(0, reach, dy).oneMinus()
    return edge(fork, taper).mul(taper).mul(dy.greaterThan(0).select(1, 0))
  }
  const forks = max(branch(0.207, 0.66, 0.088), branch(0.171, -0.86, 0.106))
  const core = edge(line, 1.12).add(forks.mul(0.68))
  const glow = smoothstep(0, 0.033, abs(line)).oneMinus()
  const diffuse = smoothstep(0, 0.15, abs(x)).oneMinus().mul(cover).mul(0.56)
  const halo = vec3(0.39, 0.59, 1).mul(glow.mul(0.38).add(diffuse))
  return color.mul(shade).add(vec3(0.75, 0.86, 1).mul(core.mul(2.35)).add(halo).mul(cloud).mul(storm.x))
}
