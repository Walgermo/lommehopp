import {
  Fn,
  Loop,
  If,
  Break,
  dFdx,
  dFdy,
  float,
  length,
  vec3,
  positionViewDirection,
  normalViewGeometry,
  positionView,
  smoothstep,
  texture,
  uv,
} from 'three/tsl'

// Relief and linear roughness share one texture. Trace from the top plane
// toward the first height crossing, then interpolate the bracket. Derivatives
// must be evaluated before non-uniform flow, including the tangent frame.
export function reliefUV(map, scale, reach) {
  return Fn(() => {
    const origin = uv()
    const dx = dFdx(origin).toVar(),
      dy = dFdy(origin).toVar()
    // Derive the frame from the geometric normal. Reading the perturbed
    // normal here would depend on the very UV this function is computing.
    const n = normalViewGeometry
    const r = dFdy(positionView).cross(n)
    const u = n.cross(dFdx(positionView))
    const t = r.mul(dx.x).add(u.mul(dy.x))
    const b = r.mul(dx.y).add(u.mul(dy.y))
    const inv = t.dot(t).max(b.dot(b)).max(1e-24).inverseSqrt()
    const v = positionViewDirection
    const view = vec3(t.dot(v).mul(inv), b.dot(v).mul(inv), n.dot(v)).toVar()
    const fade = smoothstep(reach * 0.45, reach, length(positionView))
      .oneMinus()
      .mul(smoothstep(0.055, 0.23, view.z))
      .mul(smoothstep(0.003, 0.012, length(dx).max(length(dy))).oneMinus())
    const offset = view.xy.div(view.z.max(0.24)).mul(scale).mul(fade).toVar()
    const lod = length(dx).max(length(dy)).mul(512).max(1).log2().toVar()
    const hit = origin.toVar()
    If(fade.greaterThan(0.001), () => {
      const layers = float(10).sub(view.z.mul(5)).ceil().clamp(5, 10)
      const stride = layers.reciprocal().toVar()
      const depth = float(0).toVar()
      const before = float(0).toVar()
      Loop(11, () => {
        const residual = texture(map, origin.sub(offset.mul(depth)))
          .level(lod)
          .r.sub(depth)
          .toVar()
        If(residual.lessThanEqual(0), () => {
          const ratio = before.div(before.sub(residual).max(0.0001)).saturate()
          hit.assign(origin.sub(offset.mul(depth.sub(stride.mul(ratio.oneMinus())).max(0))))
          Break()
        })
        before.assign(residual)
        depth.addAssign(stride)
      })
    })
    return hit
  })().toVar()
}
