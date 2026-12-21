# Three.js r188 adoption

**Version:** `three@0.188.0` (GitHub release [r188](https://github.com/mrdoob/three.js/releases/tag/r188), latest on npm as of 2026-12-21)
**Previous:** [three-r187-adoption.md](three-r187-adoption.md)

## Breaking changes we had to port

| r188 change | Where | What we did |
| --- | --- | --- |
| The `getAO`, `getShadow` and `getGI` renderer context hooks are removed. Materials read `context.ao` (`builtinAOContext`) and the new coverage-aware `builtinIndirectDiffuseContext` / `builtinIndirectSpecularContext` | `src/gpu/screen-ao.js` | The AO is now set as the `ao` context through `ScreenAOContextNode`, which resolves per material at build time and keeps AO = 1 for materials that `receivesScreenAO` rejects (unlit, basic, transparent, no depth write). Without the port the screen AO silently switched off. `test/screen-ao-context.browser.mjs` checks it in a real shader |
| `trackTimestamp` and `renderer.resolveTimestampsAsync()` are removed (they only warn) | `src/gpu/renderer.js`, `src/gpu/pass-timing.js`, `src/gpu/bench.js` | `?gpuStamp=1` now opts the renderer into `GPUTimer` laps (`lapGpuTimer`): one timer per renderer, ended and restarted once per frame, so each lap is the GPU span of one frame. Works on WebGPU with `timestamp-query` and on WebGL with `EXT_disjoint_timer_query_webgl2` |

## Kept as before

| r188 change | Where | What we did |
| --- | --- | --- |
| `HemisphereLight` now also lights the specular term (GGX-prefiltered sky/ground, #35612), and ambient light reflects on physical materials (#35580) | `src/gpu/sky-specular.js`, installed by `createGameRenderer` | Modes without `scene.environment` already draw their own sky reflection (toy-reflection.js and the finish/snow shaders, through `emissiveNode`), so the new term reflected the sky twice and washed out paint, skis and the gondola (`test/park-print.browser.mjs` caught it: deck print contrast 106 → 75). `SkySpecularNode` sets the renderer's `indirectSpecular` context to zero radiance with full coverage in those scenes, and to no coverage (three's own result) where an environment map lights the scene (Skistua, Hytta) |

## Adopted

| Feature | Where | Notes |
| --- | --- | --- |
| `renderer.dithering` | `createGameRenderer` | On for every mode and tier. It is folded into the output colour transform the canvas already needs, so it adds no pass. Removes banding in sky gradients, dusk and dark interiors |

## Look changes that come with r188

In scenes lit by an environment map (Skistua, Hytta) r188's more physically correct model
shows: indirect specular is scaled by multiple scattering (`iblIrradiance` removed),
`MeshStandardMaterial` uses multi-bounce AO, and clearcoat uses specular occlusion. Glossy
and painted objects there (the Skistua jumper and turntable, Hytta tableware) look slightly
different; the visual baselines were refreshed for it. Outside those two, the outdoor modes
match r187 within the suite's tolerance.

## Test harness

`__GAME__.setScene` now calls `renderer.updateFrame()` before a named jump. r188 updates
shadow maps once per camera per frame id, and the visual suite holds the draw loop, so
without a new frame id a jump drew with the previous scene's shadows (seen as missing tree
shadows in about one of three Fjellside runs). The refreshed baselines also fix stale
shadows that the wave 2 baselines had on r187 (checked by letting frames advance on r187:
same result as r188 with the fix). Wave 2's own multi-bounce AO is skipped for
`MeshStandardNodeMaterial`, because r188's physical lighting model now applies it itself.

## Free with the bump

Faster `compileAsync()` warm-up, bone matrices uploaded once per frame, cheaper shadow
passes (alpha only where used, shared shadow maps in nested renders), CSMShadowNode fade and
init fixes, fewer pipeline lookups, WebGL MSAA clamped to `MAX_SAMPLES`, nearest-filter
fallback without `OES_texture_float_linear`, and several dispose/leak fixes.

## Next (not in this change)

- Traced light: feed bounce light through `builtinIndirectDiffuseContext()` and denoise with
  the new SVGF `DenoiseNode`.
- Forest: `LOD.transition` with `lodDither`, and `Impostor`/`ImpostorAtlas` for distant trees.
- Re-test LOM-29 (sampled DepthTexture on Metal) to decide on TAAU.
