# Vannsklie spray at the moving waterline

**High impact in portrait chase, low risk.** Through the first gate two bright ribbons stretched towards the camera. Droplets from a dive also appeared in front of the wave after falling into the pond. Kvalitet and Ultra preserve the rider's depth while overlaying the pond. The subsequent [spray layer](./picture-pipeline.md) could therefore paint all the way down to the basin floor.

## Physical check

A water drop loses its distinct air–water interface when it rejoins the same liquid. See [PBRT §9.3](https://www.pbr-book.org/4ed/Reflection_Models/Specular_Reflection_and_Transmission). Following [Afterlight's isolation approach](https://developers.openai.com/blog/building-afterlight-with-astra), keep the airborne geometry fixed and move only the surface.

Use the existing 60 Hz wave map at the spray vertices. The centre's signed clearance is its world height less the displaced surface height. For a drop of radius r, the fraction of a sphere above a locally horizontal plane is q²(3 − 2q), where q is the exposed cap height divided by 2r and clamped to [0,1]. This is a smoothstep over one diameter. Use that fraction as an opacity approximation for drops and mist. Interpolate clearance over the continuous sheet and soften its intersection over 0.04 model units (3.2 mm).

This is a visibility approximation. It omits refraction through a partially merged bead and treats mist as spherical. A fixed cut or bake would miss moving crests and troughs. Emission, trajectories, wave propagation, controls, rider and scoring stay unchanged. Ytelse already writes water depth.

## Reproduction

Run `node --test --test-concurrency=1 test/pond-spray.browser.mjs test/pond-wake.browser.mjs`. At s = 80 place drops and a sheet at y = 0. Swap the water heights ±0.2 under the two sides. Count lit pixels away from the seam. Both directions gave these results with the same air-side counts before and after.

| Layer | Covered before | Covered after | Exposed |
|---|---:|---:|---:|
| Drops, WebGPU and WebGL | 96 | 0 | 96 |
| Sheet, WebGPU | 3,891–4,007 | 0 | 3,891–4,007 |
| Sheet, WebGL | 3,834–3,955 | 0 | 3,834–3,955 |

For the ordinary chase open `/vannsklie.html?grafikk=kvalitet&vaer=sol&renderer=webgpu` in portrait. Tuck down the ramp and steer through gate one. For matched frames use 412×820, DPR 1, fixed scale, Classic `createRun()`, `stepWithTrail(run, demoMask(run))` from `test/pond-demo.mjs`, and tick / 120 for both clocks. Seed visual randomness with a 32-bit LCG (42, multiplier 1664525, increment 1013904223). Draw play frames at ticks 0, 340, 364–436 by 12 and 460–538 by two.

- Across the 40 consecutive chase frames the median number changing by more than 10 in any RGB channel was 10,263. At tick 508 it was 10,926, all below row 574.
- In a 960×540 WebGL Kvalitet dive (hold tuck through entry), 7,366 pixels changed at tick 580. Snow at ticks 364 and 392 and the settled view at 630 were identical.
- At ticks 468, 490 and 508, WebGPU Ultra in blue hour changed 6,346–10,441 pixels per frame at 960×540. WebGPU Ytelse in portrait at night was pixel-identical.

## Cost

Chrome 159 on M5 Pro, same portrait Kvalitet route against b0b2f31. After warmup, alternate six-frame blocks at ticks 500, 512, 524 and 536, reversing order each pair. Repeat with reversed starting order. Synchronise each frame and use the game's GPU timer.

| Mean per frame, 48 each | Before | After |
|---|---:|---:|
| GPU span, ms | 8.76 | 8.78 |
| CPU submission, ms | 6.75 | 6.75 |
| Synchronised wall time, ms | 15.45 | 15.80 |
| Draws | 220.5 | 220.5 |
| Triangles | 1,417,695 | 1,417,695 |
| Renderer textures | 52 | 52 |

Each spray vertex samples the existing wave texture once. This adds no pass, render target or GPU readback. The two short runs moved in opposite directions on GPU time. Physical phones and sustained frame rates remain untested.
