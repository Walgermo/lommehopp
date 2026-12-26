# Forest shadows on the approach

On Fjellside, release from the centre and let the skier run straight under the gondolas. Watch the pine on the crest at course position `s=122`. Its long shadow used to switch on across the right bank at `s=91`. The same thing happened two forest strips later, at `s=179`.

## Geometry and lighting

The forest groups trees and rocks in strips 44 simulation units long. The old cutoff switched an entire strip's shadows on when its centre came within 53 units. At `s=91` the strip centred at 144 starts only 31 units ahead. Individual blockers in it already lie inside the shadow cameras' coverage.

One unit is 0.08 m in the miniature. The course places a pine at `(x,s)=(-4.12,122)`. Its nominal canopy height is `7 × 1.35 = 9.45` units (75.6 cm). With the sunny preset's direction to the sun proportional to `(-0.22,0.145,-0.965)` in XYZ, trace from the nominal crown along the opposite direction until it intersects `physics.height(x,s)`, using `z=-s`. The ray first meets the slope near `(2.78,91.75)`, about 2.48 m horizontally from the trunk. This estimate ignores individual needles, wind and snow displacement. It explains how a distant tree can shade the skier's immediate surroundings.

[PBRT on distant lights](https://www.pbr-book.org/4ed/Light_Sources/Distant_Lights) gives the parallel-ray approximation. [Microsoft's cascade description](https://learn.microsoft.com/en-us/windows/win32/dxtecharts/cascaded-shadow-maps) explains how shadow cameras cover the view. Keep each batch's original caster flag and let those cameras test the submitted geometry. The existing visibility window still bounds submissions. Distant decorative batches stay noncasting. Sun direction, wind and geometry can change, so the silhouette stays dynamic. No new baked data, shadow maps, materials or light contributions.

## Reproduction and checks

- Use `/?debug=1&vaer=sol&grafikk=kvalitet&renderer=webgpu`, Fjellside wide chase, 1024 × 600, DPR 1. Start at x=0 with no steering. For the first crossing use tick 838, for the second use 1388.
- Following [Afterlight's doorway test](https://developers.openai.com/blog/building-afterlight-with-astra), hold the same tick, wind and lighting, disable motion blur, settle traced light and draw at `s ± 0.0000625` in both directions. The 10 μm course step moves the camera 11.61 μm at the first crossing. Seed browser randomness with 34. The table counts pixels with a change above 8/255 in any RGB channel, forward. The quality WebGPU counts were identical in reverse at these crossings. The fixed-side repeat control changed zero pixels there.
- Run `node --test test/forest-continuity.browser.mjs` for a standalone WebGL low-tier regression. It checks the lit-to-shaded contrast as well as the area changing in both directions. Reinstating the cutoff failed with 3.77% and 3.49% changing by over 12 red levels. The fix produced 0.018% and 0.023%. At the first crossing the lit and shaded patches differ by 68 red levels, from about zero.
- Resume normal wind and motion blur. Start at tick 799 and draw every two physics ticks at 30 fps. Between frames 18 and 19 (zero-based) the skier crosses from `s=90.909` to `91.265`. In the right-bank rectangle `[560,945) × [255,495)`, pixels changing by over 30 red levels fell from 16,166 to 2,811. Mean absolute red change fell from 15.90 to 8.18, close to the preceding frame pair's 8.03.

## Original measurements at `59e1bbb`

Base `b0b2f31`, Chrome on an Apple M5 Pro. Replayed the old and new caster selection in the same scene. GPU times are medians of three 12-frame means per variant, using Three's timestamp queries. Order A B B A A B, starting each block at s≈86 with three warmup draws. Draws and triangles include shadows. This short sample captures a stretch where the old cutoff saved work. Timing noise exceeds some differences.

| Renderer and view | Pixels at 91 | Pixels at 179 | GPU ms | Draws | Triangles |
|---|---:|---:|---:|---:|---:|
| WebGPU kvalitet 1024×600 | 25,059 → 163 | 23,192 → 349 | 4.38 → 4.49 | 185.2 → 205.2 | 893,410 → 1,023,962 |
| WebGL kvalitet 1024×600 | 24,987 → 181 | 23,201 → 385 | 4.01 → 3.86 | 185.2 → 205.2 | 893,410 → 1,023,962 |
| WebGPU ytelse 390×844 | 12,489 → 31 | 5,212 → 40 | 1.03 → 1.12 | 97.0 → 103.0 | 339,513 → 357,185 |
| WebGL ytelse 390×844 | 12,490 → 32 | 5,232 → 45 | 0.89 → 0.72 | 97.0 → 103.0 | 339,513 → 357,185 |
| WebGPU ultra 1024×600 | 25,862 → 164 | 23,883 → 369 | 5.08 → 4.20 | 206.6 → 228.6 | 929,262 → 1,072,606 |

Three reported unchanged tracked memory within each A/B pair, including 128,639,085 bytes for desktop WebGPU kvalitet and 46,363,397 for portrait WebGPU ytelse. The two variants shared one renderer, so this is a resource counter check only. No additional assets. Additional shadow draws and triangles are the cost. The short timing samples do not demonstrate a speedup.

The scripted portrait views use desktop hardware. No physical handset or sustained thermal run. The existing 110/145-unit mobile/desktop forest visibility window and terrain streaming still have independent transitions. At the desktop visibility boundary `s=87`, 2,189 pixels changed before and 2,190 after on WebGPU quality. The fix targets the larger shadow discontinuity. Endless terrain uses a separate path.

## Bounds on the cost

The original batch sphere also covered the empty gap between opposite banks. Each fixed caster now gets a box at course construction. Each view and light camera tests the same boxes independently. A strip is skipped only when every member misses that frustum. The source matrices are fixed under the scene root. The separate moving terrain pool keeps its own culling policy.

The bough shader's two horizontal scale factors have a product below 1.67. The box allows 1.7 before placement. The four damped harmonics bound the absolute gust at 1.12. With tip flex at most 0.28 × 1.13, vertical travel is below 0.51 + 0.015 × tree height in simulation units. The bound reserves 0.6 + 0.015 × height on all axes. Rock caps can retreat by 0.16 and get 0.17 padding. Recheck these envelopes if the deformation shaders change. For Fjellside this adds 385 CPU boxes (six coordinates each, about 18 KiB of numbers before object overhead), with no extra GPU buffers, assets or passes.

The following measurements list main / original fix / bounded fix. The same browser switched among all three versions, in the order ABC CBA BAC. Each block repeats the same 12 moving frames after warm-up as above. Timing varied considerably on this busy machine.

| View | Draws | Triangles | GPU ms |
|---|---:|---:|---:|
| WebGPU kvalitet | 185.2 / 205.2 / 193.2 | 893,410 / 1,023,962 / 959,358 | 8.08 / 7.62 / 11.10 |
| WebGL kvalitet | 185.2 / 205.2 / 193.2 | 893,410 / 1,023,962 / 959,358 | 10.09 / 10.11 / 11.61 |
| WebGPU ytelse portrait | 97.0 / 103.0 / 97.0 | 339,513 / 357,185 / 337,929 | 2.25 / 2.37 / 2.42 |
| WebGL ytelse portrait | 97.0 / 103.0 / 97.0 | 339,513 / 357,185 / 337,929 | 1.35 / 1.63 / 1.31 |
| WebGPU ultra | 206.6 / 228.6 / 218.8 | 929,262 / 1,072,606 / 1,021,046 | 8.51 / 8.92 / 8.88 |

In a second WebGPU kvalitet check every one of 18 consecutive ticks used all three variants with rotating order and forced shadow updates. Median GPU times were 8.63 / 8.51 / 7.79 ms. The timing comparisons disagree. Only the reductions in submitted draws and triangles were repeatable. On portrait ytelse the draw count returned to the main baseline. Desktop kvalitet still adds eight draws and 65,948 triangles over main on this stretch.

Changing the bounds left all eight normal-motion frames around the crossing (16–23) RGB-identical to the original fix. The WebGL regression now also renders all instanced casters with frustum culling disabled and checks for differences on both sides of the visibility edges at 87 and 175 and the old shadow edges at 91 and 179. No pixels exceeded the 12-level threshold. Separate quality checks sampled the terrain, visibility and shadow edges at 26, 43, 47, 68, 87, 91, 131, 135, 175 and 179 in both directions. The largest per-side difference against the original fix was one pixel over eight levels. The distant silhouette transitions still need separate treatment.

At 91 and 179 the bounded version changed 163 and 348 pixels on WebGPU kvalitet (163 and 347 in reverse). The four other configurations retained the original forward counts in the first table. WebGPU portrait also crossed the mobile visibility edges at 78, 122 and 166, with 329, 756 and 244 pixels above eight levels respectively in either direction. In heavier fog (`sno` on WebGPU ultra), both versions changed 1,003 pixels at 87 and 34 at 91 each way. Their frames matched pixel for pixel on each side. This checks for a new culling seam at those points only.
