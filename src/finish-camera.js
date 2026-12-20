import { FINISH_POST_OFFSET } from './diorama-scale.js'
import { gate, LENGTH, clamp } from './physics.js'

// In the horizontal camera plane the opposing post projects to
// (gap*cos(a) - run*sin(a)) / (distance + gap*sin(a) + run*cos(a)).
// Solve for the last azimuth that leaves a clear strip around the helmet
// and suit. The common focal length cancels, including on portrait screens.
export function finishAzimuth(x, s, side, distance, desired) {
  const gap = FINISH_POST_OFFSET + (x - gate) * side - 0.35
  const run = Math.hypot(Math.max(0, LENGTH - s), 2.5)
  const margin = Math.atan(0.83 / distance)
  const reach = clamp((distance * Math.sin(margin)) / Math.hypot(gap, run))
  const limit = Math.atan2(gap, run) - Math.asin(reach) - margin
  return clamp(limit, -0.38, desired)
}
