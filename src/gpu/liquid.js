import { batch, buffer } from './particle-batch.js'
import * as T from 'three/webgpu'
import {
  Fn,
  attribute,
  cameraPosition,
  cross,
  dot,
  float,
  max as tMax,
  mix,
  positionGeometry,
  positionWorld,
  pmremTexture,
  smoothstep,
  varying,
  vec3,
  vec4,
} from 'three/tsl'

// Approximate the blue window bank and the amber pendants in cabin space.
// These tiny curved surfaces don't need an extra screen refraction pass.
export function liquidCoat(mat, surface, pigment, scene) {
  mat.fragmentNode = Fn(() => {
    const normal = surface.div(tMax(0.00001, surface.length()))
    const eye = cameraPosition.sub(positionWorld)
    const view = eye.div(tMax(0.00001, eye.length()))
    const facing = dot(view, normal).abs().saturate()
    const reflected = view.negate().reflect(normal)
    const fresnel = facing.oneMinus().pow(5).mul(0.96).add(0.04)
    const attenuation = facing.mul(pigment.w).negate().exp()
    const light = normal.y.mul(0.35).add(0.69)
    const body = pigment.rgb.mul(attenuation.mul(0.87).add(0.13)).mul(light)
    const window = smoothstep(0.52, 0.77, reflected.x.abs()).mul(
      smoothstep(0.09, 0.12, reflected.y.sub(0.24).abs()).oneMinus(),
    )
    const lamp = smoothstep(0.975, 0.999, dot(reflected, vec3(-0.38, 0.88, 0.28)))
    const rim = vec3(0.65, 0.82, 1).mul(window.mul(2.1).add(0.17))
    const shine = vec3(1, 0.68, 0.32).mul(lamp.mul(4.2))
    if (scene?.environment?.isPMREMTexture) {
      // The prefiltered scene is available before the first splash.
      // Use parallax correction when the environment has defined bounds.
      const gloss =
        scene.userData.roomProbe?.sample(reflected, float(0.12)) ??
        pmremTexture(scene.environment, reflected, float(0.12))
      const reflectedLight = gloss.mul(0.89).add(rim.mul(0.32))
      const reflection = mix(body, reflectedLight, fresnel)
      return vec4(reflection.add(shine).add(rim.mul(0.046)), 1)
    }
    return vec4(mix(body, rim, fresnel).add(shine).add(rim.mul(0.052)), 1)
  })()
}

// Reuse the same ring topology for both heads of a stretched stream and
// droplets after pinch-off. The cross section flattens into a thin sheet
// toward the neck and rounds out again at the two capillary rims.
export function airborne(scene, capacity, detailed = false, name = 'liquid') {
  const start = buffer(capacity),
    extent = buffer(capacity),
    ink = buffer(capacity)
  const g = new T.InstancedBufferGeometry().copy(
    new T.SphereGeometry(1, detailed ? 12 : 8, detailed ? 16 : 12),
  )
  g.setAttribute('pour', start)
  g.setAttribute('jet', extent)
  g.setAttribute('liquidColor', ink)
  const mat = new T.NodeMaterial()
  const surface = varying(vec3(), 'liquidSurface')
  mat.positionNode = Fn(() => {
    const p = positionGeometry
    const origin = attribute('pour', 'vec4')
    const jet = attribute('jet', 'vec4')
    const u = p.y.mul(0.5).add(0.5)
    const bend = jet.w.mul(4)
    const tangent = jet.xyz.sub(vec3(0, p.y.mul(bend), 0))
    const axis = tangent.div(tMax(0.00001, tangent.length()))
    const side = cross(vec3(0, 1, 0), axis)
    const wing = side.div(tMax(0.00001, side.length()))
    const lift = cross(wing, axis)
    let across = wing,
      up = lift
    const neck = smoothstep(0, 0.035, jet.w)
    const ripple = p.y.mul(9).add(origin.x.mul(19)).sin()
    const pinch = p.y.mul(p.y).mul(1.52).add(ripple.mul(0.38)).add(0.59)
    const radius = origin.w.mul(mix(float(1), pinch, neck))
    let width = p.y.mul(p.y).oneMinus().mul(neck).mul(1.15).add(1)
    if (detailed) {
      // Thin a jet into a sheared, corrugated sheet. Rotate its section
      // along the arc, raising a bead on either side of the trailing film.
      const twist = ripple.mul(0.36).add(p.y.mul(0.66)).add(origin.z.mul(3)).mul(neck)
      const a = twist.cos(),
        b = twist.sin()
      across = wing.mul(a).add(lift.mul(b))
      up = lift.mul(a).sub(wing.mul(b))
      const lip = smoothstep(0.63, 0.94, p.x.abs())
      width = width.add(neck.mul(p.y.mul(p.y).oneMinus()).mul(lip.mul(1.1).add(2.6)))
    }
    const radial = across.mul(p.x.mul(width)).add(up.mul(p.z.div(width)))
    const slope = p.y.mul(origin.w).mul(2).div(tMax(0.00001, tangent.length()))
    surface.assign(
      across
        .mul(p.x.div(width))
        .add(up.mul(p.z.mul(width)))
        .add(axis.mul(slope)),
    )
    const arc = u.mul(u.oneMinus()).mul(bend)
    const wobble = ripple.mul(neck).mul(origin.w).mul(0.53)
    const fold = detailed ? up.mul(p.x.mul(p.x).mul(wobble).mul(2.5)) : vec3(0)
    return origin.xyz
      .add(jet.xyz.mul(u))
      .add(vec3(0, arc, 0))
      .add(across.mul(wobble))
      .add(radial.mul(radius))
      .add(fold)
  })()
  liquidCoat(mat, surface, attribute('liquidColor', 'vec4'), detailed && scene)
  return {
    ...batch(scene, name, g, mat, [start, extent, ink]),
    draw(x, y, s, dx, dy, ds, r, bend, color, density = 2.35) {
      if (g.instanceCount >= capacity || r < 0.0007) return
      const i = g.instanceCount++
      start.setXYZW(i, x, y, -s, r)
      extent.setXYZW(i, dx, dy, -ds, bend)
      ink.setXYZW(i, color.r, color.g, color.b, density)
    },
  }
}
