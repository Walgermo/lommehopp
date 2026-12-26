# The finish arch in Vannsklie's low-tier water

Select Ytelse in Classic. Tuck down the ramp and steer through the gates. The arch spans most of the view by gate five. Its reflection used to be absent even on smooth water. The low tier looks up a sky, distant terrain and buoy paint. None of these knows where the finish is.

## Light path

[Afterlight's pool](https://developers.openai.com/blog/building-afterlight-with-astra) uses a mirrored eye for moving reflections. That remains the default on Kvalitet and Ultra. Ytelse and the explicit `?mirror=off` fallback have no mirror capture. Here the [water shader](../src/pond/water.js) follows its existing reflected ray to the [printed arch](../src/pond/arena.js). The result goes behind the nearer buoy paint, before the existing [Fresnel split](https://www.pbr-book.org/4ed/Reflection_Models/Specular_Reflection_and_Transmission) between reflection and transmission. The bed, wake, sun glitter and spray stay unchanged.

The mesh supplies the artwork, a half span of 11.8, a rise of 8.4, a tube radius of 1.54 and a base height of 1.12 at course distance 192. One model unit is 80 mm. Approximate the front of the tube by a plane πr/4 toward the pond, the mean depth of a semicircle over its projected width. Divide the hit coordinates by the half span and rise. The resulting radial error divided by its derivative with respect to tube offset estimates the signed distance around the tube. The two angles recover the print coordinates. Screen derivatives soften the edges and select the mip level at about 50 texels per model unit.

The exit ramp blocks a ray if it passes below the snow one unit before the crest. This single clearance test approximates the rounded ramp. The tube omits rib pinches and uses the water's existing weather tint for the artwork. Fine vinyl lighting, side occluders and reflections of spectators still require the costlier scene capture. A static image of the reflected finish would slide as the eye moved. Only the print is fixed here.

## Reproduction and controls

Run `node --test test/pond-wake.browser.mjs`. No physical arch is drawn in the control. Toggle just its reflected print from black to red with the water flat. Look from (x, 4.55, −85) at (0, 0, −120). Project sample points on the tube's front across y = 0. The baseline failed at x = −2 on WebGPU and WebGL. The corrected shader gave the same red-channel gains at −2, ±0.0000625 and 2 on both backends.

| Probe | Before | After |
| --- | ---: | ---: |
| Crown | 0 | 76 |
| Inside opening | 0 | 0 |
| Right leg | 0 | 102 |
| Foot behind snow | 0 | 0 |

Shift x from −0.0000625 to +0.0000625 and back, a 10 µm step. The isolated arch changed by at most two red levels over the whole image in both directions on both backends.

For matched play, start Classic at 412 × 820, DPR 1, fixed render scale, Ytelse, sun and fixed pond exposure 1.12. Use `stepWithTrail(run, demoMask(run))` with the [demo controls](../test/pond-demo.mjs) at 120 Hz. Seed visual randomness with the 32-bit LCG from the [reflection comparison](pond-reflections.md). Use tick / 120 for both clocks and draw ticks 0, 340, 364–388 by 12, 398, 402, 404, 416, 440, 490, 508, 542, 620, 680, 698–778 by two, 1020 and 1250.

Across the 41 consecutive WebGPU chase frames a median 7,618 pixels changed by more than 10 in any RGB channel. All 53 recorded camera and skier poses matched. At tick 750, 7,970 pixels changed on WebGPU portrait and 4,800 in a second 960 × 540 WebGL landscape run.

For a geometric check, reflect all vertices of the 216 × 32 ribbed mesh across y = 0, project them into the same portrait camera and rasterise the quads at 4× resolution. At tick 750, 7,253 changed pixel centres fell inside that 8,407-pixel silhouette. Across ticks 490, 698, 750, 778 and 1020, 88–93% of changed pixels were inside. This reference includes occluded areas and excludes edge softening and wave distortion.

## Cost

Compare 7654193 and the new shader on the same portrait WebGPU route. Warm both through tick 498. Alternate six-frame blocks at ticks 500, 512, 524 and 536, step two ticks per frame and reverse the order each pair. Use the game's GPU timer and synchronise after each frame.

| Mean over 24 frames per variant | Before | After |
| --- | ---: | ---: |
| Draws | 102.21 | 102.21 |
| Triangles | 655,082 | 655,082 |
| Renderer textures | 25 | 25 |
| Renderer bytes | 36,109,831 | 36,111,656 |
| GPU span, ms | 3.56 | 2.85 |
| CPU submission, ms | 1.29 | 1.29 |
| Synchronised wall time, ms | 16.01 | 16.26 |

The shader adds a ray projection and one conditional sample of the existing print. There were zero mirror captures and no new render targets. Renderer memory rose 1,825 bytes. Timing varied across blocks, so the lower GPU mean does not establish a speedup. Sustained performance and physical phones remain untested.
