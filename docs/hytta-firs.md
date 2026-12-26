# Hytta • light through the firs

The old snow vertices carried a broad painted impression of each crown. The suit
stayed in the same key light as the skier crossed the patches. On full graphics
the existing instanced firs now intercept the directional key in its original
shadow pass. Their alpha cutouts leave gaps for light. Remove the painted branch
term there but keep the contact hollows. Mobile and low tiers keep the cheaper
original path.

[Direct illumination and visibility](https://www.pbr-book.org/4ed/Light_Transport_I_Surface_Reflection/A_Better_Path_Tracer)
motivate applying the same visibility to the snow and the rider. The twilight
key along (−1, 0.86, −0.5) approximates bright western sky. Its colour, strength
and filter are artistic inputs. The real afterglow would be more diffuse.
The hemisphere stays lit. There is no additional bounce or exposure correction.

Hytta uses metres. The 12 m, 2048² map follows the skier at 5.86 mm per texel.
Fade the received shadow on foliage and the shared exterior snow material
(including distant roof drifts) between 3.3 m and two texels inside 6 m from
the snapped centre. This keeps the moving square projection boundary out of
view. At the wall, s = 18 m, stop submitting the crowns. Far-field shadowing
and the penumbra of branches at different heights remain approximations.

## Check the crossing

Open `/hytta.html?debug=1&renderer=webgpu&grafikk=kvalitet` at 960 × 540.
Start, leave steering neutral and watch the back of the red suit and left
foreground snow about 0.75 simulation seconds into the chase. Repeat with
WebGL. Matched Chrome captures against fc0d173 used seed 34, the ordinary
camera, the same lighting and no input, ticks 45 through 200 every five ticks
at 120 Hz. The median WebGPU frame changed 25,980 pixels by over 24/255
in at least one channel. At tick 90 this was 240,464 pixels (WebGL 241,534).
All eight sampled WebGL portrait frames at 390 × 844 on ytelse matched exactly.

Run `node --test test/hytta-firs.browser.mjs` with Chrome installed. At tick
90, disabling only the fir casters and restoring them gives these 18 × 18
patch means in the WebGL red channel, from the top left of the canvas.

| Patch (x,y)            | Enabled | Disabled | Restored |
| ---------------------- | ------: | -------: | -------: |
| Branch shadow (90,305) |   37.21 |   117.15 |    37.21 |
| Suit (471,335)         |   88.61 |   112.60 |    88.61 |
| Clear snow (830,371)   |  128.53 |   128.67 |   128.53 |

Moving 10 µm either side of s = −32.575477 and 18 m, forward and back
after warmup, showed no new full-frame cutoff. Temporal history and subpixel
rasterization still give nonzero differences on return.

## Cost

Six paired batches alternating order on M5 Pro Chrome, ticks 213–254, two
warmups and five timed frames per batch with a completion wait. Median wall
ms per draw were 6.67 → 6.63 WebGPU and 1.62 → 1.66 WebGL. These short runs
include submission overhead. Median calls 139 → 140, submitted triangles
756,193 → 812,497, textures 65 unchanged. Renderer memory grew by 3,668
bytes WebGPU and 4,396 bytes WebGL. No new geometry, textures or shadow map.
Extra alpha-tested work depends on the view and GPU. Physical phones and
sustained frame rates were not tested.
