import {
  Fn,
  cameraPosition,
  cameraViewMatrix,
  dot,
  float,
  mat3,
  max,
  mix,
  smoothstep,
  texture3D,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { particleUV } from './billboards.js'
import { smokeNoise } from './plume.js'

// A single immutable 32 KiB volume for all powder batches on this page.
// Give it a private seed so adding a plume cannot change a skier's spray.
let field
function powderField() {
  let seed = 3277
  field ??= smokeNoise(() => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296)
  return field
}

// Project the light onto the billboard in the current eye. The third
// component is a narrow forward lobe for snow lit from behind.
export function powderLight(world, daylight = vec3(-0.74, 0.42, -0.54)) {
  const ray = world.sub(cameraPosition)
  const cosine = dot(ray, daylight).div(max(dot(ray, ray), 0.0001).sqrt())
  const sun = mat3(cameraViewMatrix).mul(daylight)
  return vec3(sun.xy.mul(vec2(1, -1)), smoothstep(0.46, 1, cosine))
}

// Sample through the depth of the noise as the cloud ages. Roll fine
// eddies into the coarse plume, leaving the dense core shaded. Fade
// before the quad boundary even when two positive folds coincide.
export const powderVeil = Fn(([phase, light]) => {
  const q = particleUV().mul(2).sub(1)
  const p = vec3(q.mul(2.15), phase)
  const sample = (coord) =>
    texture3D(powderField(), coord.mul(1 / 32))
      .level(0)
      .r.sub(0.5)
  const roll = sample(p)
  const fleck = sample(p.mul(3.38).add(roll.mul(1.86)))
  const turbulence = roll.mul(0.42).add(fleck.mul(0.24))
  const r2 = dot(q, q)
  const mass = float(1).sub(r2).add(turbulence)
  const cover = mass
    .saturate()
    .mul(mass.saturate())
    .mul(smoothstep(0.66, 1, r2).oneMinus())
  const rim = smoothstep(0.04, 0.77, r2)
  const lit = dot(q, light.xy).mul(0.52).add(turbulence).add(rim.mul(0.23)).add(0.43).saturate()
  const scatter = mix(vec3(0.69, 0.81, 0.98), vec3(1.21, 1.15, 1.06), lit)
  return vec4(scatter.add(vec3(1, 0.95, 0.86).mul(light.z).mul(rim).mul(0.44)), cover)
})

// A porous sheet of snow drifting away from the ski edge.
export const skiMist = Fn(([phase, light]) => {
  const q = particleUV().mul(2).sub(1)
  const p = vec3(q.mul(3.2), phase)
  const field = (coord) => texture3D(powderField(), coord.mul(1 / 32)).level(0).r.sub(0.5)
  const fold = field(p)
  const grain = field(p.mul(3.7).add(fold.mul(1.6)))
  const density = fold.mul(1.55).add(grain.mul(1.48))
  const r2 = dot(q, q)
  const cover = smoothstep(0.08, 0.92, r2).oneMinus().mul(density.add(0.52).saturate())
  const lit = dot(q, light.xy).mul(0.72).add(grain.mul(1.25)).sub(fold.mul(0.45)).add(0.40).saturate()
  const scatter = mix(vec3(0.39, 0.51, 0.68), vec3(1.44, 1.4, 1.35), lit)
  return vec4(scatter.add(light.z.mul(0.15)), cover)
})
