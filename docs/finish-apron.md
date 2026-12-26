# The finish apron in Fjellside

Run straight from the centre gate in wide chase with `/?vaer=sol&grafikk=kvalitet&renderer=webgpu`. At tick 1950 look through the gap just left of the fir trees. A blue band used to appear across the valley in one frame.

## Why it happened

At course position `s=278`, the next strip of snow starts at 462, exactly 184 units ahead. The old test admitted all of it at once. The [finish apron](../src/finish.js) levels out by 444.6, so the entire new strip from 462 to 504 has a flat silhouette. [Atmospheric attenuation](https://www.pbr-book.org/4ed/Volume_Scattering/Transmittance) reduces contrast with distance but the opaque snow still hides the mountains behind it. A 42-unit step is 3.36 m on the model at [8 cm per course unit](../src/physics.js).

Fjellside now uses the [same forward limit as Frikjøring](streamed-piste-horizon.md). Its static tiles have the same index layout of two triangles per column per row. Submit through the last intersected row and clip it at `z = -(s + 205)`. The reach stays at the old mean of 16.4 m, or 10.96 m in the short mobile crash view. Either limit can differ from the old one by up to 1.68 m. The finite edge still moves with the camera until it reaches the end of the model at 504. This smooths that motion without adding terrain beyond the finish, streaming the race grid or changing lighting, fog, tracks or gameplay. The rear limit and the switch to short reach on a crash remain as before.

## Reproduction

Base `7654193`, Chrome on Apple M5 Pro, DPR 1. Add `debug=1`, seed browser randomness with 34 and drop at x=0 without steering. Following [Afterlight’s doorway check](https://developers.openai.com/blog/building-afterlight-with-astra), hold tick 1950, disable motion blur, settle traced light and sample `278 ± 0.0000625` in both directions. The skier moves 10 µm along the course and the desktop camera moves 10.32 µm. In the capture harness only, set the quality lens meter gain to 1, keeping the main exposure multiplier at 1.1. The low tier already bypasses the meter.

Count full-frame pixels changing by over 8/255 in any RGB channel. Unmoved controls at 278 registered zero.

| Renderer | Size | Forward | Reverse |
|---|---|---:|---:|
| WebGPU kvalitet | 1024×600 | 9,119 → 241 | 9,118 → 240 |
| WebGL kvalitet | 1024×600 | 9,151 → 228 | 9,155 → 232 |
| WebGPU ytelse | 390×844 | 10,927 → 41 | 10,927 → 41 |
| WebGL ytelse | 390×844 | 10,924 → 40 | 10,924 → 40 |

WebGPU quality also improved at 26 and 236 from 5,000 and 2,920 to 572 and 360. In first person the count at 278 fell from 1,989 to 157. At 257 and 299, where the plane reaches either end of the last strip, counts stayed at 267 and 340. With ordinary metering at 278 the counts were 9,106 → 242 in wide chase, 7,589 → 137 in near chase and 9,104 → 256 in wide ultra. Near chase stayed below 400 pixels in both directions at 5, 5.4, 47, 215, 257, 257.4, 298.6 and 299.

Restore wind and blur, start at tick 1937 and draw every two ticks at 30 fps. From tick 1949 to 1951 the skier advances from 277.877 to 278.252. In the gap `[220,400) × [325,371)` pixels changing by over 30 levels fell from 2,256 to 8 with fixed exposure. The adjacent pairs changed 13 and 5. Mean absolute maximum-channel change fell from 15.42 to 1.73. In the wider band `[140,850) × [315,380)` including moving trees and foreground, counts fell from 5,197 to 2,233. With normal metering the gap measured 2,229 → 8.

Run `node --test test/terrain-stream.browser.mjs` for the WebGL low-tier regression. The sky-to-hill check passed on both versions. On the base, 1.36% of the image changed by over 12 red levels at 278 in either direction, above the 0.2% limit. After clipping the fraction was 0.019%.

## Rendering cost

The last visible strip can add up to one draw and 53 desktop rows (17,172 triangles) just before a former boundary. It saves up to 52 rows immediately afterwards. The 16-frame crossing sample favours the latter. Desktop draws averaged 171.63 → 171.81 and triangles 852,559 → 843,669. Portrait averaged 81.81 → 82 draws and 300,537 → 296,062 triangles. With separate pages, WebGPU reported 128,647,032 → 128,647,487 bytes on desktop. The clip plane adds a shader test and a uniform. No extra passes or textures.

Assuming uniform travel across a complete strip, away from the course ends and ignoring frustum culling, the mean forward extent is unchanged. The new partial row rounds up by half a row on average (162 desktop triangles or 114 mobile). The next strip is drawn for half a strip longer, averaging 0.5 extra draws. A trial drawing every remaining strip also removed the jump at 278, but just before 26 that would admit seven extra full strips through 504 compared with the original limit.

GPU timestamps below are medians of 16-frame means with three warmup frames per block, normal metering and blur. Start each block at tick 1937 and advance two ticks per frame. Alternate old (A) and new (B) in separate pages A B B A A B. A second check switches the clipping group and draw limits within one scene in order A B B A A B B A.

| View | Separate pages, ms | One scene, ms |
|---|---:|---:|
| WebGPU kvalitet | 3.69 → 4.10 | 4.41 → 4.71 |
| WebGL kvalitet | 7.88 → 5.17 | 5.18 → 4.72 |
| WebGPU ultra | 3.73 → 5.65 | 3.57 → 4.13 |
| WebGPU portrait ytelse | 2.31 → 2.39 | 2.23 → 2.46 |
| WebGL portrait ytelse | 2.33 → 1.77 | 1.83 → 2.28 |

Timing varies significantly on this shared machine. Reversing page creation order gave 4.61 → 4.62 ms on WebGPU quality. Even two copies of the base differed by 4.11 → 7.76 ms on WebGL quality. Allow for added WebGPU cost and a possible portrait WebGL increase. No speedup claim, physical phone measurement or sustained thermal test.
