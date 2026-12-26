import { abs, clamp, float, max, min, mix, select, smoothstep } from 'three/tsl'

// Scale the virtual aperture with focus distance so a wide chase and a
// close orbit read as the same model. The boots, the body and all but the
// very tips of the 2.65-unit mono-ski (21 cm) lie inside this band: any
// deeper and the snow around the toy is as sharp as the toy itself.
export const FOCUS_MARGIN = 1

// Largest circle of confusion as a share of picture height. A 50 mm lens at
// f/2.8, focused on a model at arm's length, gives about 3 %.
export const MAX_BLUR = 0.03
const GAIN = 1.2

export function miniatureDefocus(depth, focusDepth, margin = FOCUS_MARGIN) {
  return clamp(abs(depth.sub(focusDepth)).sub(margin).div(max(0.1, depth)), 0, 1)
}

// The player steers by what lies ahead, so a chase shot holds the route in
// focus and lets only the backdrop go soft: a photographer gets the same from a
// tilted lens laid along the table. This share of the real blur stays on the
// route, enough to lift the toy off the snow behind it.
export const ROUTE_BLUR = 0.16
const READ_TIME = 1.8

/** How far beyond the toy the player must read the course at `speed` (units/s). */
export const routeAhead = (speed) => Math.min(75, 18 + READ_TIME * Math.max(0, speed))

/** Pull the focus over about half a second; a held or resumed clock cuts. */
export const pullRoute = (from, to, dt) => (dt > 0 && dt < 0.25 ? to + (from - to) * Math.exp(-dt * 5) : to)

/** Share of the real blur `beyond` the toy; `ahead` = 0 is the plain lens. */
export function routeBlur(beyond, ahead) {
  const end = max(ahead, 0.01)
  return mix(float(ROUTE_BLUR), 1, smoothstep(end, end.mul(2.4), beyond))
}

/** The largest CoC of a frame in drawing-buffer pixels, for the bokeh passes. */
export const blurLimit = (aperture, x, y) => Math.min(aperture * GAIN, MAX_BLUR) * Math.min(y, x * 1.3)

// Circle of confusion in drawing-buffer pixels. A slightly narrower opening
// along the rider's eyeline keeps the route readable. The falloff follows
// the subject even with a shifted or portrait viewport.
export function miniatureRadius(aperture, resolution, offset) {
  const tilt = smoothstep(0.04, 0.43, abs(offset.y)).mul(0.3).add(0.7)
  const radius = min(aperture.mul(GAIN), MAX_BLUR).mul(min(resolution.y, resolution.x.mul(1.3)))
  return radius.mul(tilt)
}

/** Signed CoC radius: negative in front of the focal plane, positive behind it. */
export function miniatureCoC(depth, focusDepth, aperture, resolution, offset, { fieldCurve = null, margin = FOCUS_MARGIN, ahead = null } = {}) {
  let defocus = miniatureDefocus(depth, focusDepth, margin)
  if (fieldCurve) {
    // Give close treetops at the edge of a chase view a little softness
    // even when they happen to lie at the same depth as the binding.
    const crown = smoothstep(0.12, 0.46, offset.y.negate())
      .mul(smoothstep(0.06, 0.39, abs(offset.x)))
      .mul(fieldCurve)
    defocus = max(crown, defocus)
  }
  const radius = miniatureRadius(aperture, resolution, offset).mul(defocus)
  const far = ahead ? radius.mul(routeBlur(depth.sub(focusDepth), ahead)) : radius
  return select(depth.lessThan(focusDepth), radius.negate(), far)
}

// Thin lens focused at axial distance u. At infinity the blur disc
// diameter is f² / (N (u − f)). Convert its radius into the miniature
// pass's aperture units before applying its tilt and route adjustments.
// https://graphics.stanford.edu/courses/cs448a-10/optics2-12jan10-opt.pdf
export function thinLensAperture(verticalFov, focusMm, fNumber, sensorHeightMm = 24) {
  const focal = sensorHeightMm / (2 * Math.tan(verticalFov * Math.PI / 360))
  const diameter = focal * focal / (fNumber * Math.max(1, focusMm - focal))
  return Math.min(MAX_BLUR, diameter / (2 * sensorHeightMm)) / GAIN
}
