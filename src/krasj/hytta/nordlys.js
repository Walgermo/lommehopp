import * as T from 'three/webgpu'
import {
  Fn,
  atan,
  cameraPosition,
  exp,
  fract,
  length,
  mix,
  positionWorld,
  sin,
  smoothstep,
  uniform,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { fb3, hash12, valueNoise } from '../../gpu/noise.js'
import { HZ } from './physics.js'
import { ROOF_CUT } from './chimney.js'

// A folded, luminous sheet. The bottom edge is narrow and green, with
// slower, diffuse pink-violet emission at altitude. Sample along magnetic
// field lines so the fine rays travel with the folds as the camera turns.
function curtain(a, elevation, clock, level, depth) {
  const x = a
    .add(elevation.mul(0.16))
    .add(clock.mul(0.044))
    .add(level * 17)
    .toVar()
  const warp = fb3(vec2(x.mul(4.2), clock.mul(0.17)))
    .sub(0.5)
    .toVar()
  const fold = x.add(warp.mul(0.19)).toVar()
  const low = sin(fold.mul(6.8).sub(clock.mul(0.55)))
    .mul(0.088)
    .add(warp.mul(0.13))
    .add(sin(fold.mul(19)).mul(0.025))
    .add(level)
  const h = elevation.sub(low).toVar()
  const ray = valueNoise(vec2(fold.mul(217), clock.mul(0.45)))
    .mul(0.46)
    .add(valueNoise(vec2(fold.mul(73), clock.mul(0.38))).mul(0.78))
    .add(0.24)
    .toVar()
  const density = valueNoise(vec2(fold.mul(9), clock.mul(0.27))).toVar()
  const attenuation = exp(h.max(0).mul(-1).div(density.mul(0.13).add(0.062)))
  const glow = exp(h.abs().mul(-15)).mul(0.14)
  const emission = smoothstep(-0.018, 0.022, h).mul(attenuation).mul(ray).add(glow)
  const hue = mix(vec3(0.09, 1.7, 0.69), vec3(0.08, 0.88, 1.01), smoothstep(0, 0.16, h))
  return mix(hue, vec3(1.05, 0.22, 1.38), smoothstep(0.13, 0.29, h))
    .mul(emission)
    .mul(density.mul(0.92).add(0.14))
    .mul(depth)
}

function stars(uv, scale) {
  const p = uv.mul(scale).toVar()
  const id = hash12(p).toVar()
  const center = vec2(fract(id.mul(53)), fract(id.mul(97)))
    .mul(0.72)
    .add(0.14)
  const r = length(fract(p).sub(center))
  return exp(r.mul(r).mul(-250))
    .mul(smoothstep(0.88, 1, id))
    .mul(1.25)
}

export function nordlys(dome, reduced, tier) {
  const sky = dome.userData.skyDome
  const dusk = sky.material
  const clock = uniform(0)
  const night = new T.MeshBasicNodeMaterial({
    side: T.BackSide,
    depthWrite: false,
    depthTest: dusk.depthTest,
  })
  night.fragmentNode = Fn(() => {
    const d = positionWorld.sub(cameraPosition).normalize().toVar()
    const a = atan(d.x, d.z.negate()).toVar()
    const y = d.y
    const uv = vec2(a, y)
    const blue = mix(vec3(0.022, 0.052, 0.125), vec3(0.002, 0.004, 0.025), smoothstep(0, 0.56, y))
    const starlight = stars(uv, 72)
      .add(stars(uv, 33).mul(0.7))
      .mul(smoothstep(0.02, 0.24, y))
    const aurora = curtain(a, y, clock, 0.165, 0.45).add(curtain(a, y, clock, 0.32, 0.98))
    // Only the offscreen miniature lens uses alpha as a depth channel.
    // Tier zero writes directly to the transparent browser surface.
    return vec4(blue.add(aurora).add(starlight), tier ? 0 : 1)
  })()
  // Reuse the exact ridgelines of the approach under moonlight.
  const shade = uniform(new T.Vector3(1, 1, 1))
  for (const { material } of dome.children) {
    if (material !== dusk) material.fragmentNode = vec4(material.fragmentNode.rgb.mul(shade), 1)
  }
  // Compile on the initial frame with the real multisampled lens target.
  // The first draw lies inside the near plane and shades no pixels.
  const lights = new T.Mesh(sky.geometry, night)
  lights.renderOrder = sky.renderOrder
  lights.frustumCulled = false
  dome.add(lights)
  let primed = false
  return (r, time) => {
    const roof = r.chimneyAt > 0 && r.tick - r.chimneyAt >= ROOF_CUT * HZ
    sky.visible = !roof
    lights.visible = roof || !primed
    lights.scale.setScalar(roof ? 1 : 1e-7)
    primed = true
    if (roof) {
      shade.value.set(0.045, 0.093, 0.19)
      clock.value = reduced ? 1 : time - r.chimneyAt / HZ
    } else shade.value.setScalar(1)
    return roof
  }
}
