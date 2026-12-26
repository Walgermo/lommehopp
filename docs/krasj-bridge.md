# Following the Krasj chain under Bekkejuvet

Accelerate from the start. Hold left from 1.5 to 2.7 seconds of simulation time and keep accelerating. Use the ordinary solo follow camera. At [120 Hz](../src/krasj/physics.js) the input edges are `[[0,1],[180,5],[324,1]]`. The chain around the fish boxes used to lift the camera high enough to look through the bridge sign. At tick 625 the center of the span dissolved into a cutout and the boxes obscured the skier. At ticks 652–656 the eye itself passed through the timber.

## Geometry

The [deck](../src/krasj/landmarks.js) is a 22.8 × 0.49 × 3.3 unit box centered at x = −17.177, y = −33.418, s = 116. One unit represents [80 mm](../src/physics.js) at miniature scale. For the [follow camera](../src/krasj/view.js), test the segment from the eye to the [long lens](../src/long-lens.js) focus at (x, y + 0.8, −s) against that solid box before the visibility mask. At tick 655 the old eye was at (−6.252, −33.546, −116.892), inside the deck. The new eye is already downstream at (−11.416, −38.426, −120.412).

Only the extra rise, retreat and sideways swing for a chain of impacts ease down under the span. The field of view still widens. Full restraint covers the central six units on either side from s = 113 to 130, allowing for the trailing lens. These are framing choices with 14-unit longitudinal and six-unit lateral transitions. The existing cutaway remains available, particularly for off-center runs through the abutments. Inputs, debris motion, scoring, lighting and replay data are unchanged.

## Checks

The [browser regression](../test/krasj-bridge.browser.mjs) checks deck clearance and repeats the pose after a reverse seek. With the impact state frozen at tick 625, stepping across each transition endpoint in either direction by 1/16,000 unit moved the eye by at most 0.000224 units. Retracing each step restored its position exactly.

Sweep the start of the left hold from ticks 0 to 360 in steps of 30 and its duration from 6 to 192 in steps of 6. At 16:9 and 390:720, 364 of the 832 runs stayed within six units of center throughout s = 112–130. Across those runs, ticks with the eye inside the deck fell from 242 to zero. Segment intersections fell from 3,332 to zero. No sampled run gained intersections. This test covers the main beam, excluding rails, braces and stairs.

## Motion and cost

In desktop Chrome, lock the drawing buffer and [exposure](../src/gpu/picture.js) at 1.12. Start at tick 613, use [interpolated poses](../src/krasj/interpolation.js) and advance by four times the current [crash rate](../src/krasj/cinematic.js) per 30 Hz frame. After six warmup draws per view, alternate the order of 68 pairs. Scores and event counts matched. Timing excludes capture.

| Before → after | WebGPU quality 864 × 486 | WebGL low 390 × 720 |
| --- | ---: | ---: |
| Frames with a deck intersection | 33 → 0 | 12 → 0 |
| Minimum headroom under deck, units | −0.966 → 2.622 | −0.489 → 3.046 |
| Largest frame step of eye, units | 0.625 → 0.419 | 0.639 → 0.415 |
| Median draws | 162.5 → 159.5 | 93 → 93 |
| Median triangles | 699,866 → 698,918 | 283,376 → 281,323 |
| Peak renderer bytes | 76,766,546 → 76,714,850 | 41,006,981 → 40,955,381 |
| Median CPU submission | 2.00 → 1.95 ms | 1.20 → 1.30 ms |
| WebGPU queue completion, median / p90 | 7.05 / 9.20 → 7.45 / 9.90 ms | — |

The new calculation adds three smoothsteps per active chain with no new render passes or assets. Framing changes visible geometry and pixel workload. WebGPU completion was slightly slower in this short sample. These timings include shared-machine noise and do not establish sustained or physical phone performance.
