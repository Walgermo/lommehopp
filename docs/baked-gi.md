# Hagehoppet snow light

From the centre gate in Hoppbakke, let the skier run straight. Watch the shaded side of the left rail, the red collars on the pegs and the skier's back as the grade eases towards takeoff. The nearest board has an exposed underside. There is no enclosed grandstand here.

## Diagnosis

Following [Afterlight's light isolation experiment](https://developers.openai.com/blog/building-afterlight-with-astra), hold the lens gain at 1, exposure 1.1, camera, weather time and pose fixed. On the initial 18ee431 WebGPU chase view, zeroing just the old kit's giFill changed 19,782 pixels by more than 8/255 in any RGB channel. Zeroing it and restoring the hemisphere as the old GI switch did changed 456,160. The repeat changed zero. Removing direct sky, direct key, hemisphere ground and traced bounce individually changed 398,498, 397,403, 6,172 and 81,051 pixels. These are overlapping display differences, not additive power measurements.

The old probe volume started at y=0.05, while the skier was already at y=−12.7. All 140 probes passed its solid check. A single sample near the centre, averaged over five normals, added linear RGB (0.091, 0.119, 0.182) before edge and facing weights to every kit colour, even dark paint and distant boards. It included preset sky and ground regardless of the current weather. Meanwhile the whole scene lost 65% of its hemisphere, including the piste and rider that never received this term. The old sky reduction and emissive fill are both gone from the stadium. The CPU SH utilities and their tests remain.

## Physical model

One unit is 0.08 m, +s is −Z. Sample the selected hill's height on a 41 × 193 grid every 0.5 units (4 cm), central differences over 8 cm. Store just the unit normals in RGBA8 and interpolate in world space. Rebuild on light-field creation, including venue or quality changes. No lighting bake or downloaded asset. The existing terrain chart provides snow sun visibility and sky openness. Light colour, power, direction, material normal and contact AO remain live.

For local snow normal N and receiver normal n, the diffuse ground view factor is (1 − n·N)/2, the [isotropic plane model](https://pvlib-python.readthedocs.io/en/v0.10.5/reference/generated/pvlib.irradiance.get_ground_diffuse.html) rotated to the slope. The complement sees the sky. Snow receives the positive cosine of the key, attenuated by the chart, plus diffuse sky scaled by (1 + N.y)/2. The existing snow reflectance assumption is 0.85. [NSIDC](https://nsidc.org/learn/ask-scientist/snow-cover-changing) reports up to 90% for fresh snow. No measured local albedo or lux calibration. At tick 315, the sunny key measured 3.766 renderer units along (−0.220, 0.145, −0.965), hemisphere 1.8818. At s=6 the centre grade is −0.7, so the key cosine is about 0.672.

The kit, marker faces and standard node rider materials replace their hemisphere and generic horizon bounce with this combined irradiance at full coverage. The material applies its own [diffuse reflectance and π normalization](https://www.pbr-book.org/4ed/Reflection_Models/Diffuse_Reflection). Direct lighting, lamps, specular and the original amber course field remain separate. No changes to physics. The debug switch gi=0 now removes the local reflected component while retaining direct sky and key. Default ytelse skips the chart. Explicit gi=1 on ytelse requests the quality light chart for debugging.

## Reproduce

Use /?hopp&debug=1&vaer=sol&grafikk=kvalitet&renderer=webgpu at 960 × 540, DPR 1. Use the default red jumper, gate 10 and wide camera. Seed Math.random with the LCG from tools/capture-scenes.mjs, initial state 34. Hold the loop with __GAME__.setPaused(true), set session.elapsed to 3 and call __GAME__.setScene('active-play'). This settles the terrain chart at tick 315, s=19.04944, with no input. For the fixed series substitute float(1) for meter.gain in the lens in the capture harness only. For each GI_CAPTURE_BOOKMARKS entry set camera position, lookAt and fov before placing the dome, refresh projection and focus the lens on target. Draw three times at the same tick before capture. Compare gi=0 and default on the same revision as well as baseline and default. The former bookmarks missed the slope or started under the snow.

Mean 8-bit display RGB in half-open image rectangles, origin at top left, b0b2f31 baseline and revised shader. Numbers rounded.

| View and rectangle x,y,w,h | Baseline | Revised bounce off | Revised bounce on |
|---|---|---|---|
| Underside 346,228,15,9 | 104 91 95 | 37 18 2 | 183 128 76 |
| Shaded rail 180,220,61,48 | 99 91 101 | 74 50 24 | 133 93 52 |
| Skier close 535,205,50,53 | 132 20 26 | 133 29 43 | 173 33 44 |
| Chase rider 456,252,26,81 | 131 71 76 | 143 88 101 | 163 91 104 |
| Open landing 400,245,140,85 | 240 218 203 | 244 234 237 | 244 234 237 |

The open landing changes at most one level when toggling bounce. Restoring the full sky changes the baseline scene broadly. In ordinary chase, bounce alone changes 16,141 pixels above 8/255. The overall correction changes 436,800 at fixed gain and 393,476 with metering restored. Near-white coverage (all channels ≥250) stays about 0.59%. Cloud and night checked at matching times. WebGL quality portrait 390 × 844 changes 248,064 pixels, WebGPU ytelse changes zero. The rail camera translated by ±5 µm along x, frozen pose and time, changes 198 → 336 pixels above 8/255 in either direction, under 0.07% of the image. No same-side changes above threshold. This check does not show a temporal improvement. For motion use normal exposure, wind and shutter, ticks 203–358 every five ticks at 20 fps.

## Cost and limits

Chrome, Apple M5 Pro, WebGPU quality. Two warmed pages, alternating A B B A A B. Each block resets to active play, four warmup draws then twelve advancing two ticks per draw. Median submission 1.89 → 1.85 ms. Elapsed per frame including advance and a GPU queue drain at the end of the block 2.19 → 2.19 ms. No speed claim. Both average 155.4 draws and 482,632 triangles including shadows. Tracked bytes 87,930,936 → 87,969,607 including a 31,652-byte slope texture. No physical phone or thermal run.

The local plane cannot reproduce concave interreflection or broad integration over distant snow during flight. Terrain visibility ignores thin stakes, the rider and rail shadows as blockers of light arriving at the snow. Small occluders rely on contact AO at the receiver. Geometry beyond the grid clamps to the edge. Upward faces still see blue sky. The browser test exercises a black plate, a fully blocked source, a grazing sun, darkness and known nonzero sky and sun independently. It tests the shader's response to visibility, not complete blocker coverage.

Run node --test test/stadium.test.mjs test/irradiance.test.mjs test/traced-light.test.mjs and node --test test/traced-light-context.browser.mjs.

### Window and quality changes

The local snow term shares the terrain chart lookup and its eight-unit edge fade. Use the ground's visibility before opening the sky for a raised receiver. A blocked edge texel previously extended its shade beyond the chart. The WebGL plate test now moves the same fully shaded chart outside, halfway through the border and back, then checks an empty chart. The expected midpoint is the mean of open and blocked linear radiance.

On WebGPU, repeating the fixed chase after this change was byte-identical to the first revision. Switching Kvalitet → Ytelse → Kvalitet in place, settling the trace and drawing three times at tick 315 changed no pixel by more than two levels on return. The renderer counted 47 textures initially and 49 after this round trip, including render targets. Three additional Kvalitet → Ytelse → Kvalitet cycles held at 47 and 49 textures respectively, with 29 render targets and the same texture bytes every cycle (59,623,172 and 77,159,084). Each released light field explicitly disposes its slope texture. No new full-scene pass or shadow caster.
