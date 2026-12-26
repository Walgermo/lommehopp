# Frikjøring ridge above the fjord

Start `/?fri=523131&vaer=sol&grafikk=kvalitet&renderer=webgpu` in wide chase and let the skier run straight. At tick 410 a new snow ridge used to cover a band of water in one frame. At ticks 702, 905 and 1092 further ridges appeared.

## What changes

A 42-unit strip is 3.36 metres on the model. At course position `s=26` the next strip starts at 210, or 184 units ahead. Drawing it all at once extended the snow to 226 units ahead. Fog can attenuate surface colour without erasing a silhouette against a darker background. See [PBRT on transmittance](https://www.pbr-book.org/4ed/Volume_Scattering/Transmittance). The ridge is terrain geometry and stays opaque.

For streamed pistes the forward visibility distance now stays at the old mean, 205 units or 16.4 metres. This can show up to 1.68 metres more or less snow at any particular instant. The corresponding mean for mobile crashes is 137 units. Neither distance is a physical horizon. They bound a finite model in the existing haze.

- Start building each strip 21 units earlier to preserve the usual 26 units of lead time. As before, cuts and jumps ahead can require completing a strip immediately. The pool still retains at most eight strips.
- [Submit the index range](https://threejs.org/docs/pages/BufferGeometry.html#method:setDrawRange) through the last intersected row. Both regular and restitched rows have exactly two triangles per column.
- Clip that final row at `z = -(s + 205)` using a [ClippingGroup](https://threejs.org/docs/pages/ClippingGroup.html) around the streamed terrain. The game uses Three's WebGPU renderer on both backends. A row-only prototype still moved in steps of 0.4 units on desktop and 0.56 on mobile. The plane cuts between rows. Its position depends only on course progress and the existing crash policy, so a reverse seek works the same way.

The same clipping window now applies to [Fjellside’s finish apron](finish-apron.md). [Hoppbakke](jump-ridge.md) keeps its fixed ridge. The physics height samples, snow imprints, obstacles, sun, fog, camera and sky stay unchanged. No new assets, texture maps or passes.

## Reproduction and controls

Base `b0b2f31`, Chrome on an Apple M5 Pro, DPR 1. Use the same route with `debug=1`, seed browser randomness with 34 and drop at x=0 without steering. Adapt [Afterlight's doorway check](https://developers.openai.com/blog/building-afterlight-with-astra) by holding the same tick, pose, wind and light, disabling motion blur and settling traced light. Compare draws at `s ± 0.0000625` in both orders. This moves the rider 10 µm along the course and the chase camera 14.60 µm at 26 on desktop. Count pixels changing by more than 8/255 in any RGB channel. Repeated draws without a move changed zero pixels above this threshold. Forward and reverse counts agreed.

| Renderer and view | At 26 | At 68 | GPU ms | Draws | Triangles |
|---|---:|---:|---:|---:|---:|
| WebGPU kvalitet 1024×600 | 17,350 → 32 | 7,351 → 20 | 5.07 → 6.01 | 132.0 → 132.9 | 542,556 → 554,382 |
| WebGL kvalitet 1024×600 | 17,333 → 21 | 7,345 → 19 | 11.72 → 7.14 | 132.0 → 132.9 | 542,556 → 554,382 |
| WebGPU ytelse 390×844 | 5,992 → 301 | 2,385 → 117 | 2.80 → 3.02 | 71.1 → 72.0 | 223,762 → 229,722 |
| WebGL ytelse 390×844 | 5,984 → 261 | 2,382 → 139 | 2.06 → 2.20 | 71.1 → 72.0 | 223,762 → 229,722 |

On desktop WebGPU the next two crossings at 110 and 152 fell from 6,531 and 5,118 to 22 and 24. The counts at 5.4, 21 and 47 stayed at 11, 32 and 9. Checks on the first, intermediate and last rows at 5, 25.8, 26.2, 37.4, 47.4 and 89.4 remained at 34 pixels or fewer after clipping.

With wind and motion blur restored, start at tick 394 and draw every two ticks at 30 fps. Between frames 6 and 7 the course position advances from 25.813 to 26.071. In the ridge rectangle `[90,850) × [260,360)`, pixels changing by more than 30 levels fell from 13,230 to 524. Adjacent pairs changed 569 and 555 pixels after the change. Mean absolute maximum-channel difference fell from 12.07 to 2.26.

## Cost and limits

Timings are medians of three 14-frame means per variant, using Three's GPU timestamps with three warmup frames after reaching 24. Order A B B A A B in separate pages of one browser. Most samples are **before** the old edge, where the new method draws more terrain. In another WebGPU kvalitet run spanning a whole strip (21 samples, first tick reaching each target 12, 14, …, 52) the medians were 5.80 → 5.93 ms, 118.38 → 118.86 draws and 557,941 → 557,293 triangles. Timings varied on the shared machine. No speedup claim. WebGPU tracked 109,069,816 → 109,897,695 bytes on desktop at the end of the short run, including one additional geometry from earlier staging. Texture bytes did not change. Portrait samples used a desktop GPU. Physical phones and sustained thermal load remain untested.

Run `node --test test/terrain-stream.test.mjs` for turns, seeks, landing tracks, draw limits and short-range switching. Run `node --test test/terrain-stream.browser.mjs` separately for the WebGL low-tier image regression at six positions. The latter checks snow-to-water contrast and limits the area changing by over 12 red levels to 0.2% in either direction.

The WebGL browser test on the base revision failed at 26 and 68 with 2.31% and 0.99% changing. With clipping the same locations measured 0.019% and 0.025%.
