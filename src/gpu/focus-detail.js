import { smoothstep, vec2 } from 'three/tsl'

// Four diagonal taps restore fine surface detail only on the focus plane.
// `focus` (1 = sharp) gates it; without one, alpha is the mask (alpine views
// supply their own depth gate and use alpha to reject the separate sky).
export function focusDetail(frame, st, centre, resolution, strength, focus = null) {
  const p = vec2(1.35).div(resolution)
  const q = vec2(p.x, p.y.negate())
  const mean = frame
    .sample(st.add(p))
    .add(frame.sample(st.sub(p)))
    .add(frame.sample(st.add(q)))
    .add(frame.sample(st.sub(q)))
    .mul(0.25)
  const contrast = centre.rgb.sub(mean.rgb).clamp(-0.11, 0.11)
  return contrast.mul(strength).mul(smoothstep(0.89, 1, focus ?? mean.a.min(centre.a)))
}

// A capped buffer is bilinearly enlarged by the compositor. Restore some
// local contrast on the toy instead of sharpening distant bokeh or mist.
export function displayDetail(width, height, density, renderWidth) {
  const physical = width * density
  if (physical * height * density < 3840 * 2160 || !renderWidth) return 1
  return 1 + Math.min(0.55, Math.max(0, physical / renderWidth - 1) * 0.8)
}
