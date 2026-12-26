# Light under the Fjordrush gallery

The lower shortcut is open at both ends and along its sides. Its roof already casts a sun shadow. The snow, timber and rider still received full diffuse skylight, and the ice and crystal highlights stayed bright in shadow. With a black sky and both lights off, a 384 × 288 linear capture of the ice at x = 0, s = 220 contained 1,295 pixels with red ≥ 4/255, peaking at 43/255. The new shader gives zero on both backends.

## Which light reaches each surface

* The sun now drives snow glitter, forward scattering and the GGX solar reflection through the same shadowed light as the piste. The existing highlight ceiling is calibrated to the clear key (5.42 × 1.04). A snow shower has a weaker key. Sky reflections, rim, bank colour and local lamp light stay separate. No second shadow map is needed.
* For diffuse skylight, integrate the missing part of the sky with cosine weighting. See the [reflection equation](https://visualcomp.ucsd.edu/classes/cse168/sp24/lectures/168-lecture6.pdf) and [Heitz et al. on integrating a cosine over a polygon](https://eheitzresearch.wordpress.com/415-2/). For a parallel rectangle, the integrand on the roof plane is h² / (π r⁴), with perpendicular separation h and distance r. Integrating over an infinite strip gives half the difference of q / hypot(q, h) at the signed edges q. Multiply the two perpendicular strip results as a cheap estimate for the rectangle.
* The two panels share dimensions with the rendered timber. At seed 152 the projected rectangle is 13.460 × 29.827 scene units, tilted −0.484 radians. The snow at x = −19.9695, s = 694 sits 5.708 units below it along the normal, or 457 mm at the game's 80 mm per unit. The strip product blocks 70.72% there. The finite flat rectangle integral gives 73.63%. The largest absolute error at 13 centreline samples from s = 676 to 712 every three units was 3.33 percentage points. These numbers compare geometric models of the same roof.
* Mean panel height, a neutral 12% return for reflected light and a half-cosine orientation weight for tilted receivers are assumptions. The estimate fades out within 1.25 units of the roof to avoid self-shading, and from 24 to 32 units horizontally to bound the fragment work. It omits detailed beam occlusion, coloured interreflection and directional sky variation. Only the first covered glade is modelled.

## Scope

Only the snow, timber, structural paint and skier materials opt in to the roof mask. The renderer, water, forest and sky keep their existing contexts. Transparent materials and materials with their own contexts are skipped. A course vote releases the borrowed rider materials before the next course installs its mask. Run `node --test test/rush-gallery.test.mjs` to exercise clear → snow shower → clear, including the printed bib.

Outside the roof area the intentional difference is how the sun colours and attenuates snow highlights. In a WebGPU sweep of ticks 80, 365, 650 and 850 on seeds 152 and 143, mean absolute channel differences from main were 0.035–0.192 of 255 in clear weather and 0.048–0.473 during the shower. At most 1,065 of 518,400 pixels differed by over 15 levels. The sweep reused the renderer across the weather change and a return to seed 152. Camera positions, draws and triangle counts matched.

## Reproduction and checks

Run `node --test test/rush-terrain.browser.mjs` in Chrome. With ambient light alone the centre patch averaged 20.33 → 7.78 in linear red bytes. Direct light alone stayed at 16.33 with and without the sky mask. Removing the mask restored the original ambient reading. Holding the simulation and terrain fixed, move the camera by −1, 0, +1, 0, −1 steps of 1/16000 unit at each portal and both 32-unit limits. The largest range of patch means was 0.0032 red bytes or less on either backend.

For a moving comparison use the near chase camera and a single time-trial skier starting at lane zero with packed recovery. At each 60 Hz tick, aim at the course line 16 units ahead, blending toward the covered glade's x with smoothstep from its start to five units before entry. Steer by 0.28 × lateral error − 0.26 × lateral velocity, clamped to ±1. Leave tilt and jump neutral. Compare seed 152, ticks 1048–1120 every three ticks. This crosses both openings. The affected area exceeded 30% of the 960 × 540 frame in 13 of 25 samples and fell below 0.1% after the exit. This is an optional route, with about 0.6 seconds directly under shelter.

At tick 1089, 223,019 of 518,400 WebGPU pixels changed by more than 15 levels in any display channel. Mean display luma in the piste crop (200,390)–(600,462) went from 89.98 to 58.27. The rider's bib (461,279)–(489,311) went from 87.52 to 68.43. The distant opening (410,170)–(530,225) held at 207.76 → 207.64. These are display values after processing.

## Cost

Chrome, twenty alternating pairs at fixed poses after warming up, shutter disabled. Quality used the pose above. Low used the snowy seed 143 at tick 1048 in a portrait viewport. Calls and triangles matched in every pair. The table gives normal frame counts. Every sixth draw included a periodic pass on both versions, bringing quality to 156 calls and 890,083 triangles, low to 124 calls and 495,417 triangles. The extra bytes are renderer-reported program and uniform data. There are no new textures, geometry, passes or downloaded assets.

| Backend and viewport | Calls | Triangles | Extra tracked bytes | Median draw submission, ms | Median draw through completion, ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| WebGPU 960 × 540 | 129 | 707,559 | 17,267 | 4.90 → 5.40 | 9.70 → 10.70 |
| WebGL 390 × 720 | 97 | 394,013 | 16,146 | 2.55 → 2.50 | — |

WebGPU completion includes waiting for the queue. The initial renderer-wide mask added 76,134 tracked bytes in the same quality shot. Restricting the mask to relevant materials cut that overhead by 77%. The fixed-pose timing sample showed a 1 ms median increase and p90 rose from 12.61 to 13.73 ms. During the 25-frame chase with shutter enabled, median WebGPU completion was 17.8 → 17.1 ms. Holding its final pose outside the gallery for 50 alternating pairs gave 10.40 → 10.75 ms median and 12.45 → 14.41 ms p90. These host timings vary with load. WebGL finish returned too quickly to infer GPU time. Sustained performance and physical phones remain untested.
