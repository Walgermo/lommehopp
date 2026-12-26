# Fjordrush finish reflections

**High visual impact, low risk.** Follow the skier off the last jump towards the ice shelf. As the chase camera comes down, a dark patch used to swallow the sky between the reflected mountains. The ship and cliffs still appeared, even in full daylight.

## Why it happened

The reflected camera uses an extra X flip to preserve winding. Only the pond camera had enabled the layer containing the sky. Open rays in the fjord mirror therefore returned black. Between 7 and 16 model units above the water, the chase progressively replaces the distant estimate with this local capture. At 7 units (56 cm) and below, nearby open water could lose the entire sky contribution.

Following [Afterlight's reflection test](https://developers.openai.com/blog/building-afterlight-with-astra), isolate what the reflected camera sees. Along a specular ray the nearest visible surface supplies the radiance, or the sky if nothing blocks it. See [PBRT §9.3](https://www.pbr-book.org/4ed/Reflection_Models/Specular_Reflection_and_Transmission) and [§13.1](https://www.pbr-book.org/4ed/Light_Transport_I_Surface_Reflection/The_Light_Transport_Equation).

Enable the live dome inside the existing clipped mirror pass. Test its depth, keep its normal back faces in Fjordrush and restore material state before drawing the main view. The same sky responds to weather and wind. A baked replacement would miss moving clouds and changing occlusion. The water's normal distortion, Fresnel term, haze, lens metering, mirror size and update schedule stay unchanged.

## Controls

Run `node --test test/water-mirror.browser.mjs` in Chrome. Only the reflected camera sees the test dome. Freeze the waves at 0.2 s and change it from black to blue. Count pixels below row 319 of 960×540 gaining over 20 blue levels. A red box blocks the sky. At least 95% of its red reflection must remain within one blue level. All six samples retained at least 99%.

| Eye x, y, 20 units from box | Open pixels before, either backend | WebGPU after | WebGL after |
|---|---:|---:|---:|
| −3, 2 | 0 | 160,345 | 160,345 |
| 0, 3 | 0 | 149,463 | 149,464 |
| 3, 5 | 0 | 131,807 | 131,808 |

## Matched chase and cost

Use course 123456 with one skier starting at x = 0, near chase, Kvalitet, WebGPU, 960×540, DPR 1, fixed render scale. Seed visual randomness with a 32-bit LCG (42, multiplier 1664525, increment 1013904223). Initialise the finish approach at 42 s, s = 1032 and speed 23, on the course height with vertical speed and pitch from the next unit of slope. Step the normal race with no input at 60 Hz. Draw at local ticks 0, 40, 50, 56 and 60 through 107. This exercises ordinary play from a seeded approach.

Across the 48 consecutive frames the median count changing by more than 10 in any RGB channel was 98,554 of 518,400. At tick 96 the open water crop x = [313,452), y = [200,248) went from mean RGB (8,63,80) to (70,114,144). Normal exposure adaptation is active. The top 76 rows changed by at most two levels in that frame.

A second run used Ytelse on WebGL at 412×820, drawing ticks 0, 40, 68, 96 and 120. At tick 96, 84,854 pixels gained more than 10 levels. The frame at tick 120, with the eye above the local mirror range, was pixel-identical.

Each capture adds one draw of 2,208 triangles and no textures. In Chrome 159 on M5 Pro, warm each version, then alternate ten-frame blocks over ticks 60–99, reversing the order each pair. Synchronise the queue after each frame. The comparison uses b0b2f31 and the game's GPU timer.

| Mean, 40 frames each | Before | After |
|---|---:|---:|
| Draws | 98.8 | 99.3 |
| Triangles | 730,120 | 731,224 |
| Renderer textures | 57 | 57 |
| GPU span, ms | 6.01 | 5.97 |
| CPU submission, ms | 4.11 | 4.17 |
| Synchronised wall time, ms | 16.02 | 16.45 |

These short samples do not establish a speed change. Physical phones and sustained play remain untested. The distant fjord still uses its original direction map, with a darker band between the mountains at the horizon. The local mirror still reuses frames between updates and clips below the waterline.
