# Shadows from the landing crowds

High visual impact along the three sunlit landing rails, low implementation risk. There were uninterrupted strips of bright snow under the spectators. The fence, trees and skier blocked direct light. The painted wooden figures only received shadows.

## Light transport

[PBRT §13.4](https://www.pbr-book.org/4ed/Light_Transport_I_Surface_Reflection/A_Better_Path_Tracer) tests visibility on the segment to the sampled light. The park approximates this with [shadow maps](https://threejs.org/manual/en/shadows.html). Make the same moving instance batch a caster in the existing maps. The 38 figures per stand turn, nod and clap. A fixed baked patch could not follow these poses or changing lamp directions. Keep the original occluder geometry, sun angle, lamp intensity, penumbra, bias, ambient fill, culling and shadow refresh policy. No separate darkening painted onto the snow.

The toy scale is 80 mm per course unit. At the first stand the figures are about 5–6 units across the slope from the skier. The daytime 30-unit shadow span gives a nominal 1.17 mm texel at 2048 or 2.34 mm at 1024. Filtered shadows have finite resolution and can miss details smaller than this. The change follows the existing light policy, including no new shadows where lights have them disabled.

## Compare against b0b2f31

Open /triksparken.html?debug=1&prewarm=0&vaer=sol&grafikk=kvalitet&renderer=webgpu with the modern figure, run camera, 960×540. No pop. Hold down on ticks 389–500 and Space on 419–520, inclusive at 120 Hz. Look behind the red and blue rail on landing. Capture ticks 560–695 every five ticks at 24 fps. Use the same seeded visual randomness (32-bit LCG 1664525, 1013904223, seed 34). Repeat in WebGL Ytelse 390×844. Switch to vaer=natt to see the floodlights on Kvalitet or Ultra.

At tick 650, 10,209 pixels changed by >12/255 in any RGB channel in daylight (8,247 above 32). At fixed pose with just casting switched on and off in the same renderer the result was 10,207–10,210. Low portrait changed 4,311 pixels. All 28 moving WebGPU samples matched in tick, course position, air, grab, pitch and yaw.

Hold tick 330 at s = 41 ± 0.0001 and tick 1005 at 137 ± 0.0001, in both directions after assets settle. The WebGPU counts over 12 increased from 133 to 138 at entry and 96 to 97 on the return at exit. WebGL portrait had 79 → 79 and 56 → 61. The unit regression checks the visible casters and reversible pose at every stand on both geometry tiers. Run `node --test test/park-*.test.mjs`.

## Cost in Chrome on M5 Pro

Six alternating AB/BA pairs from ticks 700 to 741 with two warmups then five moving frames each. Median batch time per draw through WebGPU completion or WebGL finish. Counters below are the last frame of the first block including shadow refresh.

| View | ms | Draws | Triangles | Renderer bytes added |
| --- | --- | --- | --- | --- |
| Day WebGPU Kvalitet | 3.95 → 4.01 | 93 → 94 | 593982 → 632574 | 80 |
| Day WebGL portrait Ytelse | 1.96 → 1.47 | 66 → 67 | 310169 → 328259 | 80 |
| Night WebGPU Ultra | 4.83 → 5.12 | 139 → 142 | 723792 → 839568 | 240 |

The first stand submits 603 instances per refreshed shadow map, 64 triangles each on desktop or 30 on the compact tier. Ultra at night can refresh two lamps and the directional light. This is the most expensive case tested. No new textures, maps, assets or geometry. Timings are noisy, especially WebGL. No speedup claim, physical phone test or sustained benchmark.
