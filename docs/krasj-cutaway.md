# Keeping the first sled crash visible

Accelerate and steer right for the first quarter second in Krasj. Release right and keep accelerating. Both snowmen survive. The sled breaks at tick 143. The automatic camera swings past the first snowman, with its hat covering the skier at tick 152. A single visibility test then removed the whole snowman, including its shadow.

## Geometry and scope

The [ridge layout](../src/krasj/layout.js) puts the first snowman at x = 0.7 and s = 16. Its 2.4 × 3.25 × 1.78 unit box corresponds to 192 × 260 × 142 mm at the [miniature scale](../src/physics.js) used by the [Krasj lens](../src/krasj/view.js). At tick 152 the camera is at x = 0.121 and s = 15.864, inside the footprint and only 0.47 units above the top. The ray to the rider still clears the hat. The lower part of the frame does not.

[Prop rendering](../src/krasj/props.js) now uses the signed clearance from that ray and from the eye to drive the [same screen-door mask](../src/forest.js) as the [lodge walls](../src/krasj/lodges.js). Each intact solid has its own coverage. Its geometry stays in place and still casts a shadow. Coverage depends only on the current pose, so scrubbing works in either direction. Windows retain their paired frame and pane cutoff. Debris, collision timing and scoring are unchanged.

The transition widths are artistic choices. Coverage ramps over 0.75 units around the padded ray and over 2.15 units near the lens, allowing one unit below the eye for its downward view. The first fifth of the segment protects targets near the rider. The fade eases out behind the eye. Quality and ultra use the [lens resolve](../src/gpu/bokeh.js) to integrate partial coverage. The direct low tier retains its original cut because the pattern was conspicuous there, so that tier can still show the original pop.

## Checks

Use the gameplay follow camera with cinematics on, input edges `[[0,9],[30,1]]` and the [live interpolator](../src/krasj/interpolation.js). At 960 × 540, quality, tick 152, the central area from 40–60% across and 40–75% down contained 17,070 → 330 navy pixels on WebGPU and 17,070 → 329 on WebGL. This proxy for the hat counts red below 75, green below 100 and blue above both 70 and 1.2 × green on an 8-bit scale.

The former cutoff is at tick 152.9607056. Sample offsets −1, 0, +1, 0, −1 in steps of 0.0001 tick. Comparing the two sides, 143,433 → 4 pixels on WebGPU and 143,443 → 3 on WebGL changed by at least 40 in any RGB channel. The original discontinuity affected 27.7% of the frame. No pixels crossed that threshold on the return to the same pose. A separate [regression test](../test/krasj-props.test.mjs) holds the rider and clock fixed while crossing the lateral boundary in 1/16000-unit camera steps. Low-tier WebGL at 390 × 720 matched the baseline pixel for pixel in 18 paired captures.

## Cost

In desktop Chrome, warm both views for six draws at tick 143. Alternate their order over 60 pairs at fixed resolution, stepping by twice the current [crash rate](../src/krasj/cinematic.js) in simulation ticks per 60 Hz frame. Both views used identical scores and camera positions. Median submission excludes screenshot capture. Only the WebGPU measurement waits for queue completion.

| Quality, 960 × 540 | Draws | Triangles | Submission | Through completion | Peak renderer bytes |
| --- | ---: | ---: | ---: | ---: | ---: |
| WebGPU | 136 → 136 | 686,057 → 685,550 | 2.30 → 2.40 ms | 5.45 → 5.50 ms | 82,947,936 → 82,947,940 |
| WebGL | 99 → 99 | 555,980 → 555,974 | 1.60 → 1.65 ms | — | 82,959,831 → 82,959,576 |

WebGPU p90 through completion was 7.70 → 8.40 ms. The existing batches gain one float per intact instance slot, 524 bytes of attribute data. A fully cut prop can still cost geometry and shadow work. These short measurements include normal scene variation and do not establish sustained frame rates or performance on physical phones.
