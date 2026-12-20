import { dot, mix, smoothstep, vec3 } from 'three/tsl'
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
      const lit = color.add(glow.rgb)
      const luma = dot(lit, vec3(0.2126, 0.7152, 0.0722))
      return mix(lit, vec3(luma), 0.086).mul(edge.mul(-0.27).add(1))
    },
    dispose: () => glow.dispose(),
  }
}
