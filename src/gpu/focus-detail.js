import { smoothstep, vec2 } from 'three/tsl'

// Four diagonal taps restore fine surface detail only on the focus plane.
// Compact views store focus coverage in alpha. Alpine views supply their
// own depth mask and use alpha to reject the separately rendered sky.
export function focusDetail(frame, st, centre, resolution, strength) {
  const p = vec2(1.35).div(resolution)
  const q = vec2(p.x, p.y.negate())
  const mean = frame
    .sample(st.add(p))
    .add(frame.sample(st.sub(p)))
    .add(frame.sample(st.add(q)))
    .add(frame.sample(st.sub(q)))
    .mul(0.25)
  const contrast = centre.rgb.sub(mean.rgb).clamp(-0.11, 0.11)
  return contrast.mul(strength).mul(smoothstep(0.89, 1, mean.a.min(centre.a)))
}
