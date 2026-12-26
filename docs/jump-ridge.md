# A steady ridge behind Hoppbakke

Watch the blue snowline against the bright mountains on the right of the takeoff. From gate 10 on Hagehoppet, a whole strip of snow appeared just before the skis reached the end of the timber.

## Why a fixed ridge works here

The old forward limit admitted a 42-unit strip once its near edge was less than 184 units ahead. At `s=26`, only 3.2 cm before the lip, that moved the edge from 210 to 252 in one frame. The next step was at 68. [Atmospheric attenuation](https://www.pbr-book.org/4ed/Volume_Scattering/Transmittance) still leaves a silhouette where blue snow occludes the brighter background.

[Frikjøring needs a moving limit](streamed-piste-horizon.md) because its course has no end. All three jumps have a short landing and runout. Keep their playable grid unchanged through 168, then draw one fixed strip from 168 to 294, the former extent after the second step. Its edge shares every position with the adjoining strip. It stays outside the rows that carry ski tracks and the crash inset. The same material, shadows, fog, camera and physics apply. Other courses keep their existing grids.

The [hill profile](../src/jump.js) is linear along the centre here. Its remaining bank waves have longitudinal angular frequencies 0.1 and 0.2. The largest possible second derivative in the downhill direction is `0.28 × (3 × 0.1² + 2 × 0.2²) = 0.0308`. With 140 intervals across three strips, spacing increases from 0.3 to 0.9 units. The linear interpolation error bound along a column is `0.0308 × 0.9² / 8`, under 0.25 mm on the model. This bound excludes transverse interpolation and shading. Against all three original strips displayed together at full density, WebGPU quality renders at 5, 10, 18, 25, 26, 26.4, 29, 40 and 47 differed by at most one RGB level.

Check the 168 boundary if adding longer hills. A simulation sweep covered all 19 gates on Hagehoppet, Blinken and Stormegga, each with no push or a push at 62.9 × HILL, and trim targets −0.37, 0 and +0.52. Of 342 trials, the latest landing was at 74.95. All 203 successful runouts stopped by 93.05. The crash mesh reserves 11 units ahead.

## Reproduce

Use `/?hopp=1&debug=1&vaer=sol&grafikk=kvalitet&renderer=webgpu`, centre gate, no push or trim, browser randomness seeded with 34. Base `c791ac6`, Chrome on Apple M5 Pro, DPR 1. Follow [Afterlight’s doorway check](https://developers.openai.com/blog/building-afterlight-with-astra). At tick 380 hold pose, lighting and time, settle traced light and disable motion blur. Draw at 26 ± 0.0000625 in both directions. This moves the rider 10 µm and the desktop camera 18.4 µm. The table counts whole-frame pixels changing by over eight levels in any RGB channel.

| Renderer | Size | Forward | Reverse | GPU ms |
|---|---|---:|---:|---:|
| WebGPU kvalitet | 1024×600 | 18,370 → 148 | 18,371 → 149 | 4.02 → 4.86 |
| WebGL kvalitet | 1024×600 | 18,416 → 172 | 18,422 → 178 | 5.51 → 7.21 |
| WebGPU ytelse | 390×844 | 5,370 → 124 | 5,370 → 124 | 2.78 → 2.99 |
| WebGL ytelse | 390×844 | 5,348 → 97 | 5,348 → 97 | 1.98 → 2.57 |
| WebGPU ultra, Stormegga | 1024×600 | 20,388 → 166 | 20,392 → 170 | 5.36 → 5.52 |

The table’s unchanged-position controls changed at most one pixel above eight levels. In the ridge rectangle `[450,1024) × [55,240)` WebGPU kvalitet changed 18,222 → 0 pixels. Restore motion blur and draw every two ticks at 30 fps starting after tick 367. From tick 379 to 381 the skier advances from 25.985 to 26.210. Pixels changing over 30 levels in the same rectangle dropped from 8,332 to 232. The previous frame pair changed 274 after the fix. The next pair crosses the takeoff itself and still has substantial camera motion.

On a separate Stormegga jump, pushing at 25.16 and holding trim to −0.37 gave enough distance to check 68. On desktop WebGPU kvalitet the forward counts fell from 20,134 to 170 at 26 and stayed at 65 and 161 at 47 and 68 respectively.

Run `node --test test/terrain-stream.browser.mjs` separately. It checks the WebGL low-tier sky-to-ridge contrast and guards both directions at 16.5, 26, 26.4 and 47. On main the contrast check passed, then the 0.2% area limit failed at 26 with 2.27% changing by more than 12 red levels. With the fixed ridge the fraction was 0.030% and the contrast remained 63 red levels.

## Cost

The table uses GPU timestamp medians of three 16-frame means per version, three warmup frames each, in order A B B A A B with separate pages. WebGPU kvalitet averaged 156.1 → 155.3 draws and 896,519 → 859,664 triangles. Three tracked 124,790,695 → 117,090,835 bytes. Portrait samples saved 23,660 triangles and about 4.96 MB. No new assets, shader variants or passes.

The apparent timing increase varied with page order. Reversing creation order gave 4.30 → 4.36 ms on desktop WebGPU. A second check kept both geometries in one scene and switched visibility for four 16-frame blocks per variant, A B B A A B B A. Median GPU times for desktop quality were 4.19 → 4.13 ms on WebGPU and 7.38 → 6.76 on WebGL. For portrait ytelse they were 2.18 → 2.44 and 2.52 → 2.48 respectively. The draw and triangle reductions repeated. The timings do not establish a speedup. Portrait WebGPU may still cost more. No physical phone or sustained thermal run.
