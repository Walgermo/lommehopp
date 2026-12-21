# Traced light

Far sun shadows, sky visibility and snow bounce for the main game, traced against the course and kept between frames.

- Module: `src/gpu/traced-light/` (`scene-chart.js`, `trace.js`, `nodes.js`, `index.js`)
- Wired: `src/scene.js` (`syncTracedLight`, `traced.update`), settings in `renderFeatures(tier).tracedLight`
- On for kvalitet and ultra. Ytelse has none of it: no hooks, no texture, the same shaders as before.
- A/B: `?realism=-traced` (all of it), or `-traced-sun`, `-traced-sky`, `-traced-bounce` for single parts
- Tests: `node --test test/traced-light.test.mjs`, and `test/traced-light-context.browser.mjs` for the three parts in a real shader (WebGL)
- Stats: `window.__LOMMEHOPP_TRACED__` (`bakes`, `bakeMs`, `lastBakeMs`, `pending`)

## Why this shape

WebGPU has no hardware ray tracing (the acceleration-structure and ray-query proposals are drafts), so engines that ship in a browser trace in software. The method here is the one Unreal's Lumen uses for landscapes when it traces in software: rays against a height field, with the results cached in world space instead of traced again per pixel per frame. The caching is also the core idea of mote.gs ("keep the hit"); nothing else of mote is used, because it is a complete splat renderer that needs 64-bit atomics and cannot share a frame with three.js.

## How it works

1. **Scene chart.** The course seen from above as height layers, built from the same `height(x, s)` and `obstacles` that physics uses: `ground` (snow), `top` (pines as cones, rocks as half ellipsoids) and `stand` (where rays start: the snow, or a rock's own surface).
2. **Trace once.** Every chart texel traces a cone towards the key light (sharp near the caster, soft far from it) and, on a four times coarser grid, a fan of horizon rays for sky visibility and bounce. Bounce is the share of the hemisphere that looks at sunlit snow. Slope alone does not count as occlusion, because the lit pass already handles it through the normal.
3. **Keep.** The result is one RGBA8 texture (sun, sky, bounce, ground height). A window of 96 x 288 units (352 on ultra) follows the rider. The next window is traced a few milliseconds a frame (`budgetMs`) and swapped in. The light is traced again when the sun or moon turns by more than about 1.5 degrees. The hooks and a blank chart of the final size are installed at load, so every lit shader compiles once, in its final form; a traced chart landing only changes a texture and a few uniforms. Named debug scenes call `settleLight()` so captures do not depend on how many frames came before.
4. **Read.** Lit materials sample the texture at their world position through the renderer's r188 lighting context (`src/gpu/render-context.js` lets screen AO and traced light share it):
   - `shadow` with `shadowLight` (three's `builtinShadowContext`): the traced sun fades in where the shadow cascades end, the way distance-field shadows continue beyond cascades in Unreal. three multiplies it into the key light only, never the head lamp. The context holds one light's shadow.
   - `indirectDiffuse`, alpha (`builtinIndirectDiffuseContext`, coverage): the blocked part of the sky scales the material's indirect diffuse light, on top of screen AO. It is not put in the `ao` context, because r188's physical materials lift that by multi-bounce for the receiver's albedo, which on snow turns 0.5 into about 0.85.
   - `indirectDiffuse`, RGB: bounce, scaled by the key light and a snow albedo of 0.85. three adds it as is, so the screen AO contact shade is multiplied in here.
   Fragments more than 0.5 to 2.5 units above the snow (a pine's crown, a rider in the air) leave the ground's sun and sky hits behind.

## Checked

- `traceSun`: shadow length of a pine, penumbra that widens with distance.
- `traceSky`: cos² of the wall angle in a conical pit (exact), open sky on a plain slope and on the crown of a mound.
- A job traced in slices equals one traced at once, byte for byte.
- Before and after captures on the WebGL backend in software (SwiftShader): ytelse is pixel-identical with and without the feature.

## Measured

Apple M5 Pro, Chrome 159, WebGPU on Metal, 960x540, kvalitet, 600 scripted frames, three interleaved runs per variant (`tools/bench-run.mjs` with `BENCH_QUERY`), 21 December 2026, with `budgetMs` 2, on three r187 (before the move to r188's context):

- **Shaders:** no measurable cost. With all three hooks removed (`-traced-sun,-traced-sky,-traced-bounce`) the frame costs the same as with them. No extra pass, no extra pipelines, the same shadow-map renders.
- **CPU:** +1.2 to 1.4 ms a frame at the median while a window is being traced, which is what the budget asks for. A window takes 340 to 500 ms of CPU in all.
- **Hitches:** none. 0 pipelines are created during play (before the hooks were installed at load, 44 were, in a 200 to 300 ms frame).
- **Do not read GPU timestamps for this A/B on Apple Silicon.** "GPU ms" rose from 11.7 to 17.7 (main game) with the feature on, but a control that only burns 2 ms of CPU a frame, with the feature off, raised it from 11.1 to 27.2. The timestamp follows CPU load under uncapped pacing.

`budgetMs` is 1 since then; that setting has not been measured.

## Not done

- The trace runs on the main thread. A worker would take it off the frame entirely, but the terrain's height function is a closure and cannot be posted to one as it is.
- Main game only. Fjordrush, Vannsklie, Triksparken and Krasj do not have it.
- The outer forest and course props (gondola, stadium, lift) are not in the chart, so they cast no far shadow and no sky occlusion.
- Reflections are not traced.
- `tracedSunNode` (the same cone trace per pixel) builds but is not wired in and has not run on a GPU.
