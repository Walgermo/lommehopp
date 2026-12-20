import { dot, mix, smoothstep, vec2, vec3, screenSize } from 'three/tsl'
import { bloom } from 'three/addons/tsl/display/BloomNode.js'

// Filter the exposed light before ACES compresses the warm highlights.
// Kept inside the miniature lens so there is only one full-size composite.
export function cabinLens(frame) {
  const glow = bloom(frame, 0.19, 0.37, 1.08)
  glow.resolutionScale = 0.25
  return {
    finish(color, st) {
      const p = st.sub(0.5)
      const edge = smoothstep(0.05, 0.55, dot(p, p))
      // A symmetric pair in each axis restores contrast on the plane of
      // focus without sharpening out-of-focus silhouettes or specular peaks.
      const pixel = vec2(1.35).div(screenSize)
      const a = frame.sample(st.add(pixel))
      const b = frame.sample(st.sub(pixel))
      const c = frame.sample(st.add(vec2(pixel.x, pixel.y.negate())))
      const d = frame.sample(st.sub(vec2(pixel.x, pixel.y.negate())))
      const mean = a.add(b).add(c).add(d).mul(0.25)
      const detail = color.sub(mean.rgb).clamp(-0.11, 0.11)
      const inFocus = smoothstep(0.89, 1, mean.a.min(frame.a))
      const lit = color.add(detail.mul(0.26).mul(inFocus)).max(0).add(glow.rgb)
      const luma = dot(lit, vec3(0.2126, 0.7152, 0.0722))
      return mix(lit, vec3(luma), 0.086).mul(edge.mul(-0.27).add(1))
    },
    dispose: () => glow.dispose(),
  }
}
