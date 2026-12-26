# Vannsklie reflections after entry

**Visual impact high, risk low.** From the first gate, the Norwegian flags, spectators and finish arch used to lose their colours in the water as the chase camera came down. During turns their reflections also slid sideways between updates.

[Afterlight's pool experiment](https://developers.openai.com/blog/building-afterlight-with-astra) suggests testing the virtual camera's view separately from the main camera. For a flat surface at y = 0, reflecting the eye across the plane reproduces the specular ray. The first visible surface along that ray determines the returned light. See [PBRT §9.3](https://www.pbr-book.org/4ed/Reflection_Models/Specular_Reflection_and_Transmission) and [§13.1](https://www.pbr-book.org/4ed/Light_Transport_I_Surface_Reflection/The_Light_Transport_Equation).

## Diagnosis and fix

The chase composes its eye at 3.16 units above the water. After contact that height left only 53% planar weight even on perfectly flat patches. Screen-space misses mixed sky into reflections of solid structures. Reusing a 46 ms capture also locked elevated objects to old water coordinates. Their virtual images lie below the plane and have different parallax.

Use the current reflected camera for flat patches. Skip the 22-step screen ray when its weight is zero. The wake still blends up to 58% screen-space data and the outer 4.6% of the capture still feathers into fallback data. These weights and the local wave disturbance estimate are visual approximations. The bank depth test, foam, bed, fixed exposure (1.12) and Fresnel indices (air 1, water 1.333) are unchanged.

An 8 cm model unit makes the pond 9.6 m long. The 60 Hz wake solver propagates at 6 units/s (0.48 m/s), a game input. Same-frame contact at s = 54 cannot perturb a patch near s = 103. The virtual image needs the moving eye and current scene, so baking it would miss parallax, changing weather and moving buoys. Static or approach views retain their original capture cadence. Ytelse keeps its sky fallback.

The first fix still drew a second copy of all solid geometry for wake reflections. The lens already has visible colour and view distance for the current eye. After drawing the solids and before adding water and spray, one screen quad copies resolved linear colour and unpacks the covered distance into a separate target. This avoids reading and writing the same texture. Direct draws without a lens keep the existing padded capture.

## Reproduction and measurements

Run `node --test --test-concurrency=1 test/water-mirror.browser.mjs test/pond-wake.browser.mjs test/screen-reflection.browser.mjs test/water-prewarm.browser.mjs` in Chrome. In the 960×540 test, a 7 × 2 unit red panel sits at (0, 2.4, −120), behind an optional 2.5-unit dark screen at z = −113.5. Measure the mean absolute red-channel difference between pre-entry and remote-contact frames in an 85 × 21 pixel rectangle centred on the projected virtual image. No grain, motion, exposure adaptation or wave step intervenes.

| Eye (x, y) at z = −90 | Before, levels /255 | After |
|---|---:|---:|
| −4, 1.8 | 28.45 | 0 |
| 0, 3.16 | 11.88 | 0 |
| 4, 4.6 | 0 | 0 |

Both WebGPU and WebGL returned the same values. At the lowest angle the blocked sample fell from 19.32 to 2.75 red levels. A separate panel removal control showed no red-panel bleed behind a solid screen. The excess came from the fallback. The regression crosses the half-screen edge by 10 µm in both directions, then moves 4 cm in one 60 Hz frame and compares against a fresh capture. Motion error was 3.15–5.02 levels before and below 1 after.

For ordinary play, open `/vannsklie.html?grafikk=kvalitet&vaer=sol&renderer=webgpu`, Classic. Tuck down the ramp, then steer left through gate one and back right. Watch the flag reflection on the right. For the matched render, use `makeView` at 960×540, DPR 1 and fixed render scale. Seed random draws with the 32-bit LCG (42, multiplier 1664525, increment 1013904223). Step `createRun()` via `stepWithTrail(run, demoMask(run))` at 120 Hz using `test/pond-demo.mjs`. Draw play frames at ticks 0, 400, 404, 410 through 470 by six, then 476 through 560 by two. Use tick / 120 for scene and lens time, with motion enabled.

- At tick 528 (4.40 s, s = 74.725), 104,726 of 518,400 pixels changed by more than 10 in any RGB channel. None in the top 220 rows changed by more than one.
- In the reflected flag crop x = [660,820), y = [367,456), the median count of pixels with R > G + 4 rose from 0 to 273.5 over 14 frames (514–540 by two). This measures readable red in this view. The controlled panel test checks physical consistency.
- The initial fix also covered portrait Ytelse at night and Ultra at blue hour on WebGPU. Ytelse had no mirror captures. Rechecked 412×820 portrait Kvalitet on WebGL in cloud with the lens copy. The browser tests exercise lens captures during prewarm and check that distance follows a moving foreground marker across an MSAA resize on both backends. Physical phones and sustained frame rates remain untested.

## Cost

Headless Chrome 159 on M5 Pro, same 960×540 WebGPU Kvalitet route against b0b2f31. Warm both paths. Alternate before/after in six-frame blocks starting at ticks 500, 512, 524 and 536, reversing order each pair. Use the game's GPU timestamp timer and synchronise each frame. These are lightweight development-server samples.

| Mean per frame, 24 frames each | Original | Fresh mirror only | Original, rerun | Fresh mirror + lens copy |
|---|---:|---:|---:|---:|
| GPU span, ms | 7.44 | 7.03 | 15.37 | 12.83 |
| CPU submission, ms | 3.60 | 4.07 | 8.97 | 8.59 |
| Synchronised wall time, ms | 16.17 | 16.31 | 20.50 | 17.88 |
| Draws | 232.2 | 277.5 | 232.2 | 212.0 |
| Triangles | 4,757,408 | 5,838,631 | 4,757,408 | 4,218,438 |
| Renderer textures | 53 | 53 | 53 | 52 |

The median GPU span moved from 7.08 to 7.21 ms in the first run. The rerun had higher host load, with GPU medians of 11.37 and 12.68 ms. The draw and triangle counts fell below the original. The timings do not establish a speedup. Both paths start with the drawing buffer size, including render scale. The lens copy uses ten bytes per pixel for RGBA16F and R16F, with no depth attachment. Even the smallest positive Kvalitet capture used a scale of 25/32 after rounding, then 8% padding on each side, at least 14 bytes per pixel for RGBA8, RGBA16F and depth. Ultra pads by 10%. At 3840×2160 the new attachments take 79.1 MiB against at least 90.9 MiB previously. Those are logical sizes, excluding driver overhead. Run `node --test test/reflection-policy.test.mjs` for the budget and projection checks from portrait through 4K. The single-sample planar mirror remains capped at 768 px on Kvalitet and 1024 px on Ultra.

The screen-space wake loses the previous 8% / 10% guard band. Its existing edge feather, planar and sky fallbacks still apply. Comparing the two fixes at tick 528, the mean maximum RGB difference was 0.106 of 255 on WebGPU and 0.022 on portrait WebGL. Respectively 2,024 and 98 pixels changed by more than 10. Fine reflected geometry can still alias and disturbed water depends on screen-space visibility.
