import { abs, clamp, max, min, smoothstep } from 'three/tsl'

// Scale the virtual aperture with focus distance so a wide chase and a
// close orbit read as the same model. Keep the entire 2.65-unit mono-ski
// in focus, including the offset from the boot to the tracked chest.
export const FOCUS_MARGIN = 1.55

export function miniatureDefocus(depth, focusDepth, margin = FOCUS_MARGIN) {
  return clamp(abs(depth.sub(focusDepth)).sub(margin).div(max(0.1, depth)), 0, 1)
}

// Circle of confusion in drawing-buffer pixels. A narrower lens opening
// along the rider's eyeline keeps the route readable. The falloff follows
// the subject even with a shifted or portrait viewport.
export function miniatureRadius(aperture, resolution, offset) {
  const tilt = smoothstep(0.04, 0.43, abs(offset.y)).mul(0.52).add(0.48)
  const radius = min(aperture.mul(0.42), 0.009).mul(min(resolution.y, resolution.x.mul(1.3)))
  return radius.mul(tilt)
}

export function miniatureCoC(depth, focusDepth, aperture, resolution, offset, fieldCurve) {
  // Give close treetops at the edge of a chase view a little softness
  // even when they happen to lie at the same depth as the binding.
  const crown = smoothstep(0.12, 0.46, offset.y.negate())
    .mul(smoothstep(0.06, 0.39, abs(offset.x)))
    .mul(fieldCurve)
  return miniatureRadius(aperture, resolution, offset).mul(max(crown, miniatureDefocus(depth, focusDepth)))
}
