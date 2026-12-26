# Atmospheric perspective in the distant Fjordrush reflection

Look between the two headlands just left of the ship while leaving the last jump. A dark vertical strip appeared beneath the pale mountain. The local mirror already sees the sky. The strip comes from the separate, precomputed bank reflection beyond that mirror.

## Which light path changed

A reflected view includes the path from rock to water as well as the path from water to eye. [PBRT on specular reflection](https://www.pbr-book.org/4ed/Reflection_Models/Specular_Reflection_and_Transmission) gives the ray direction and Fresnel fraction. [Beam transmittance](https://www.pbr-book.org/4ed/Volume_Scattering/Transmittance) multiplies along the path. The finish already fogs the eye-to-water distance. The reflected rock stayed at full contrast regardless of the distance on the other side of the reflection.

Use the coastal [height fog](../src/gpu/noise.js) on that missing segment. [The coast shader](../src/alpine-materials.js) uses extinction 0.000149 per world unit at the bake origin and exponential falloff 0.0028 per unit. Sea level is 394 units lower. The starting extinction is therefore `0.000149 × exp(394 × 0.0028)`, about 0.000449 per unit. These are authored values. The course uses 0.08 m per unit at miniature scale.

[The baked map](../src/alpine.js) already stores the first shore radius at 1/16 unit resolution. Estimate the remaining path as the nonnegative difference between that radius and the eye-to-water distance. This assumes a shallow, nearly radial ray near the finish. It can misestimate the path on steep or oblique views, or when another bank is visible behind the first. Use the current fog colour for scattered light. The water shader still computes coverage, local mirror blending and Fresnel separately. No new bake, texture fetch, postprocessing or pass. Water position, wave slope, eye and weather stay live.

## Reproduction and controls

1. Race Fjordrush on course 123456 with a centred rider in near chase. At 960 × 540 WebGPU Kvalitet, watch the horizon from the pier to the first gulls. Repeat at 412 × 820 WebGL Ytelse.
2. For matched frames, seed visual randomness with 42 using the game's 32-bit LCG. Use one rider, x = 0, s = 1032, speed 23, height from the course, pitch and vertical speed from its one-unit forward difference. Start at 42 s, advance the normal race at 60 Hz without input. Lock render scale and draw at relative ticks 0, 40, 50, 56, 60, 68, 76, 84 and 92. For motion, draw every third tick from 23 to 116 with normal metering and waves.
3. At tick 68, cast a flat-water reference ray by mirroring the eye and ray direction about y = 0. At pixel (340, 124), the ray met the actual mountain mesh at 3,237 units, with 174 to the water. The nearest baked radius was 3,107. At (300, 124), the mesh hit was 586 units away and the baked radius 585. These controls establish the depth difference. Waves, filtering and the spatial average of three radius taps change the exact shading.
4. Following [Afterlight's threshold experiment](https://developers.openai.com/blog/building-afterlight-with-astra), hold the same frame, fix gain and shift the eye ±0.0000625 units (±5 µm) horizontally, forward and back. In the horizon crop x = [265, 390), y = [97, 152), the largest change was one RGB level in either direction before and after.
5. Run `node --test test/water-mirror.browser.mjs`. With waves held at 0.2 seconds, change only the synthetic bank distance. On both backends, mean red for solid rock was 109.51 at both 600 and 3,100 units before, then 117.55 and 137.56 after. Empty sky held at 156.29 for both distances. The near box and sky occlusion checks still pass.

## Matched chase measurements

Mean RGB at tick 68 in 8-bit output. Crop bounds exclude the right and lower edges.

| View and crop | Before | After |
| --- | --- | --- |
| WebGPU, x 335–353, y 116–141 | 119, 153, 185 | 156, 182, 207 |
| WebGPU, adjacent x 288–306, same rows | 174, 198, 221 | 174, 199, 221 |
| WebGL portrait, x 88–117, y 213–242 | 124, 155, 184 | 156, 179, 203 |
| WebGL portrait, adjacent x 44–72, same rows | 174, 197, 220 | 174, 197, 220 |

The strip remains slightly darker than the surrounding water. This preserves the distant land contribution. The bank map still approximates visibility and its silhouette.

## Short cost sample

Desktop Chrome, warmed to tick 59. Alternate six-frame blocks over ticks 60–77, A B B A A B, with a second reversed round on WebGPU. Measure GPU timestamps, CPU submission and wall time through queue completion. The before variant skips the new air segment at shader construction. Means per frame follow.

| View | GPU ms | Submit ms | Wall ms | Draws and triangles, both | Renderer bytes |
| --- | --- | --- | --- | --- | --- |
| WebGPU, 36 frames each | 5.26 → 5.76 | 2.43 → 2.36 | 15.97 → 15.88 | 101 and 744,740 | 97,583,048 → 97,583,674 |
| WebGL, 18 frames each | 2.13 → 2.29 | 1.61 → 1.56 | 16.67 → 16.66 | 72.6 and 437,743 | 55,721,075 → 55,721,681 |

GPU times increased in these short samples. The two WebGPU rounds differed by +0.75 and +0.24 ms. Texture counts held at 57 and 32 respectively. The samples do not establish sustained frame rate or physical phone cost.
