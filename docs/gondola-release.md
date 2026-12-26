# The starting gondola after release

The last countdown frame showed a suspended cabin. The first live frame removed it and its shadow, even when the skier and camera had hardly moved. Both Fjellside and Fjordrush now keep the same mesh on its cable until the existing start station leaves the scene. Retracted supports and the touchdown puff stay hidden. No changes to controls, race state, scoring, audio, camera or recorded poses.

## Motion and light

- The simulation defines 0.08 m per world unit in [physics.js](../src/physics.js). The existing [cabin animation](../src/drop.js) travels 1.25 units (10 cm) across the cable between −0.23 and +0.65 presentation seconds. Its cubic [Hermite smoothstep](https://docs.gl/sl4/smoothstep) stops with zero velocity. The boarding lane stays fixed as the skier steers away. The cabin origin remains 2.90 units (23.2 cm) below the cable, including the existing parabolic rise at the moving attachment.
- The solo signal occurs at animation time zero. During the half-speed start each 120 Hz simulation tick spans `2 × sqrt(0.08) / 120` presentation seconds. Photo mode freezes that tick. Rush already plays 0.38 s of the traverse after touchdown during countdown, leaving 0.27 s on the race clock. Reduced motion keeps the carriage stationary.
- These are authored positions and timing. The station stop and rigid hanger approximate a powered lift. There is no load-dependent cable deflection or pendulum model. As in [PBRT’s direct lighting visibility test](https://www.pbr-book.org/4ed/Light_Transport_I_Surface_Reflection/A_Better_Path_Tracer), an intervening object can block light after it leaves the camera view. The same mesh continues to cast into the existing shadow maps, so the shadow can follow the actual sun and terrain. Geometry and materials stay shared. A baked shadow would miss the changing attachment and illumination.

## Reproduction

1. Open `/?race&vaer=sol&grafikk=kvalitet&renderer=webgpu` at 960 × 540, select Fjellside, stay in the middle and start. Watch the cabin above the skier across the start signal. Pause near the start, enter photo mode and resume. Retry at both outside lanes.
2. Open `/fjordrush.html`, use a standing start and follow the red cabin and its shadow on the right of the start line. Repeat with a crowded grid at 390 × 844 using `?grafikk=ytelse&renderer=webgl`. A rolling practice start should have no cabin.
3. The deterministic render probe used the solo scene with `createRun(0)` and the Rush view with `createCourse(123456)`, `createRace` and centre starts. It rendered each side of the signal at ±5 µs with an additional horizontal camera offset of ±0.0000625 units (±5 µm), forward and backward. The two modes keep their own countdown and chase camera transforms. Checks used a fixed seed, stationary ski pose, fixed meter gain and fixed graphics tier, following the [Afterlight threshold test](https://developers.openai.com/blog/building-afterlight-with-astra). The comparison switched the released mesh off for the old behavior in the same scene. Motion captures restored metering and real fixed-step skiing at 24 sampled frames per second.

## Measured result

Mean absolute RGB change per channel across the signal, in 8-bit image values. Pixel rectangles use top-left coordinates with the right and bottom edges excluded. The goal is a smaller discontinuity, including any residual focus or camera change.

| Region | Before forward / back | After forward / back |
| --- | --- | --- |
| Solo cabin (345, 0) to (568, 255) | 110.16 / 109.21 | 8.95 / 8.60 |
| Rush cabin (330, 0) to (490, 210) | 83.28 / 83.28 | 10.22 / 10.14 |
| Rush shadow (560, 343) to (908, 392) | 37.53 / 37.53 | 6.85 / 6.85 |
| Solo portrait, upper half | 89.00 / 89.00 | 56.58 / 56.58 |
| Six-player Rush portrait, upper half | 82.14 / 82.14 | 0.16 / 0.16 |

The existing solo portrait camera still pitches about 60 pixels at handoff. The cabin remains visible across that change. In normal chase motion it exits above the skier. Crossing the existing station culls in both directions at 45 units solo and 65 in Rush (±5 µm) gave unchanged whole-frame differences to three decimals. The CPU test also checks the stop, seeking, retries, hiding unused lanes and reduced motion. Replays without a launch keep their existing presentation.

## Short render sample

Local desktop Chrome, same scene 50 ms into the start. Three warmups and four timed draws per block, alternating A B B A A B. Medians over 12 samples per side. GPU timestamps and renderer counters include variable shadow refresh work.

| View | GPU ms before → after | Draws | Triangles | Reported bytes both |
| --- | --- | --- | --- | --- |
| WebGPU quality solo | 6.37 → 5.93 | 108 → 109 | 270,553 → 276,133 | 84,007,541 |
| WebGPU quality Rush | 8.01 → 8.15 | 151 → 152 | 750,497 → 756,077 | 92,336,349 |
| WebGL low solo portrait | 1.63 → 1.90 | 64 → 65 | 256,301 → 261,881 | 49,215,398 |
| WebGL low Rush portrait, six riders | 2.12 → 2.63 | 129 → 133 | 454,017 → 476,337 | 51,848,318 |

One additional visible cabin uses 5,580 triangles per pass. At the same time in motion, a shadow refresh added four total draws in solo and two in single-rider Rush versus the old frame. No added asset downloads or render targets. These short timings are noisy and do not establish sustained performance, full lobby cost or physical phone behavior.
