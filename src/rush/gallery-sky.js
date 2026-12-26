// Cosine-weighted sky visibility under the covered shortcut. The rider,
// timber and moving snow patch sample the same world-space opening.
import * as T from 'three/webgpu'
import {
  abs,
  dot,
  float,
  Fn,
  If,
  max,
  normalWorld,
  positionWorld,
  smoothstep,
  uniform,
  vec4,
} from 'three/tsl'
import { addRenderContext } from '../gpu/render-context.js'
import { roofLine } from './bridge.js'

// A strip on an infinite plane parallel to a Lambertian receiver blocks
// 1/2 [q / hypot(q, h)] between its edges, h the plane separation.
// Approximate a rectangle by multiplying the two strip view factors.
function strip(x, half, h2) {
  const end = (q) => q.div(q.mul(q).add(h2).sqrt())
  return end(half.add(x))
    .add(end(half.sub(x)))
    .mul(0.5)
}

// The two pitched boards project to a rectangle when viewed normal to
// the slope. Use their mean height and projected width for diffuse light.
export function galleryRoof(g, height) {
  const { angle, eave } = roofLine(g, height)
  const pitch = 0.34,
    width = 7.17,
    offset = 3.35
  const length = (g.exit - g.entry + 2.4) / Math.cos(angle)
  return { angle, eave, pitch, width, offset, length, roofY: eave(g.s) + 0.98 }
}

export function gallerySky(renderer, course) {
  const g = course.glades.find((g) => g.covered)
  if (!g) return () => {}
  const { angle, pitch, width, offset, length, roofY } = galleryRoof(g, course.height)
  const centre = uniform(new T.Vector3(g.x, roofY, -g.s))
  const up = uniform(new T.Vector3(0, Math.cos(angle), Math.sin(angle)))
  const along = uniform(new T.Vector3(0, Math.sin(angle), -Math.cos(angle)))
  const halfX = float(offset + (width / 2) * Math.cos(pitch))
  const halfS = uniform(length / 2)
  const coverage = Fn(() => {
    const p = positionWorld.sub(centre)
    const shade = float(0).toVar()
    const d = max(abs(p.x), abs(p.z))
    If(d.lessThan(32), () => {
      const h = dot(p, up).negate()
      const h2 = max(h.mul(h), 0.04)
      const blocked = strip(p.x, halfX, h2).mul(strip(dot(p, along), halfS, h2))
      // Approximate the lobe by a hemisphere about the roof normal.
      // Up-facing snow loses the full share, downward surfaces none.
      const facing = dot(normalWorld, up).mul(0.5).add(0.5)
      shade.assign(
        blocked
          .mul(facing)
          .mul(smoothstep(0, 1.25, h))
          .mul(smoothstep(24, 32, d).oneMinus()),
      )
    })
    // Allow a neutral 12% return from the dark boards and snow banks.
    // The directional light and lamp field are separate.
    return shade.mul(0.88)
  })()
  return addRenderContext(renderer, (value) => {
    const before = value.indirectDiffuse ?? vec4(0)
    return {
      ...value,
      indirectDiffuse: vec4(before.rgb, before.a.oneMinus().mul(coverage.oneMinus()).oneMinus()),
    }
  })
}
