# Sunlight below the Fjordrush picnic shelf

Follow the left lane past the picnic on course 152. The rock and snow wall blocks the sun. Previously the snow received the skier's shadow while the hillside itself cast none. The ice, skier and other moving props can now enter and leave the same shadow.

## Geometry and assumptions

A [distant light](https://www.pbr-book.org/4ed/Light_Sources/Distant_Lights) has parallel rays. The course uses a fixed direction toward the sun proportional to (−0.84, 0.48, −0.62) in (x, y, z), with z = −s. Weather changes the light's strength. The shadow camera follows the race. A ray starting in air and entering the solid hillside crosses a triangle whose outward normal points away from the sun. Keep those triangle indices once per course and reuse the fine grid's exact positions. A dedicated layer submits them only to the existing shadow camera, alongside normal moving casters. No additional pass or texture.

At x = 0, s = 440, the mesh height is 282.424 units. Sample the ray in steps of 0.005 times the direction above. Interpolate each crossed unit square using the same diagonal as the rendered triangles. It enters the shelf at a multiplier of 10.27 (11.8 units along the ray). The bank eventually rises 4.95 units above the ray, or 396 mm at the game's [80 mm per unit](../src/physics.js). At x = 6 on the same row the ray clears the bank. These are geometric checks on the model, independent of the depth map or its bias.

The caster represents the fixed terrain, omitting transient grooves, snow spray and shader relief. The existing finite shadow region, filtering, bias and moving casters are unchanged. A future change to the sunlight direction or base mesh would require rebuilding the face selection.

## Light controls

Run `node --test test/rush-terrain.browser.mjs`. At both sample points the test isolates the key light and measures mean red in linear bytes on WebGPU and WebGL. The covered patch reads 65.23 with terrain casting disabled, zero with it enabled. The clear patch reads 82.57 and drops to zero after moving a separate box onto its sun ray. Ambient-only at the covered patch stays at 20.33 either way. The ordinary layer and indirect lighting remain functional.

## Chase reproduction

- Start one centred rider with packed recovery on seed 152, near chase, Chrome DPR 1. At 60 Hz aim for `course.line(s + 16) − 4 × clamp((s − 220) / 35, 0, 1)`. Steer by 0.28 times lateral error minus 0.26 times lateral speed, clamped to ±1. Leave tilt and jump neutral.
- For stills, seed visual randomness at 42 with the 32-bit LCG (1664525, 1013904223), lock the initial tier and set meter gain to 1. Draw at ticks 0, 690, 706, 714, 722, 730, 738, 744, 748, 752, 756, 760, 764, 768, 772, 776, 780, 786 and 792. The moving comparison uses automatic metering and draws every third tick from 697 through 790 after the initial draw.
- At tick 760 the skier is at x = 0.32, s = 440.30. Mean absolute RGB difference exceeds 20 levels in 180,463 of 518,400 WebGPU pixels and 137,115 of 337,840 low WebGL pixels. In the landscape image, display luma drops from 125.82 to 100.81 around the bib (437,286)–(489,328) and from 160.29 to 106.48 on the track (352,423)–(516,484). The sunny bank (845,313)–(914,351) holds at 217.94. A snow shower on course 143 also shows the shadow on low WebGL.
- As a reference, remove the extra index buffer and let every visible fine strip cast. Across the 18 measured chase frames, 17 match pixel-for-pixel. At 690 two pixels differ by more than 8 levels. The reference costs 66,240–88,320 extra triangles in the approach.
- Following [Afterlight's boundary experiment](https://developers.openai.com/blog/building-afterlight-with-astra), hold tick 760 and move the eye from −5 to +5 µm horizontally and back. In the shadow edge region x = [514,870), y = [299,459), mean absolute RGB change stays below 0.016 levels. No pixel exceeds 8 levels before or after. Translating the light and target together by the same steps also keeps every pixel in the region under 8.

## Cost on desktop Chrome

Warm through 749. Alternate six-frame blocks AB BA AB over 750–767 with equal poses per pair. Repeat twice on WebGPU with reversed order on the middle run. Values are means including the normal pass cadence. GPU timestamps and synchronized wall times are in milliseconds.

| View | Frames per version | GPU | Wall | Calls | Triangles | Textures |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| WebGPU quality 960 × 540 | 54 | 7.53 → 7.19 | 15.75 → 15.94 | 190.83 → 191.83 | 983,565 → 992,320 | 56 |
| WebGL low 412 × 820 | 18 | 4.99 → 4.80 | 16.66 → 16.67 | 165.89 → 166.89 | 623,074 → 631,829 | 31 |

The shadow draw adds 8,755 triangles and 105,140 renderer-tracked bytes on seed 152. Five local Node measurements of the one-time selection and mesh construction were 3.0–4.8 ms. The three WebGPU run means changed by +0.86, −1.88 and +0.004 ms. Timing noise exceeds any consistent speed difference. Physical phones and sustained frame rates were not tested.
