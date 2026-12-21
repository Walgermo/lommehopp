# Render-pass audit — redundant scene draws

Goal: cut repeated full-scene work from planar reflections, wet-floor / refraction paths, shadow maps, and secondary cameras — without changing gameplay or scoring.

## Pass inventory (after WebGPU migration)

| Pass | Where | Full scene? | Notes |
| --- | --- | --- | --- |
| Main colour | `scene` / pond / rush / park `draw` | Yes | Primary camera. Lens and pond SSR write packed view-Z as a second MRT output of this draw (`src/gpu/view-z-mrt.js`) |
| Planar water mirror | `src/pond/water.js`, `src/rush/water.js` via `src/gpu/planar-mirror.js` | **Yes** | Reflected camera + Y-clip; shadows off for the pass |
| Fjord backdrop | `src/alpine.js` `bakeReflection` | No | Baked `DataTexture` (analytic / precompute) |
| Water refraction / wet bed | Pond & rush water TSL | No | `refract` + bed / caustic sampling — no second camera |
| Toy / ski “wet” reflection | `src/toy-reflection.js` | No | Hemisphere probe, not a scene re-draw |
| Shadow maps | Directional / spot lights | Geometry subset | `src/gpu/shadow-policy.js`: re-rendered only when the light, its frustum centre or a caster changed (plus an idle cadence per tier); extra cameras in a frame reuse the map. `renderer.shadowMap.autoUpdate` is not read by r187. See [performance.md](./performance.md) |
| Lens stack | `src/lens.js` | No (after scene) | Shafts + exposure meter + film quads; tier 0 skips. Kvalitet/ultra resolve 4× MSAA in the scene target |
| Split-screen | `src/rush/view.js` `drawSplit` | **2× main** | Forces lens tier 0; previously also 2× mirror |

## What was already good

- Pond mirror: temporal reuse (`0.012` / `0.046` s), RT capped (320 / 544), spray+water hidden, `shadowMap.autoUpdate = false`.
- Distant fjord banks: baked reflection map (no live camera).
- Refraction / pond floor: analytic — not a secondary render.
- Ready-screen draw gate (~40 ms) already limits idle main-pass rate.

## Concrete reductions (this PR)

1. **Shared `makePlanarMirrorPass`** — one implementation for pond + Fjordrush; stats for benches; `?mirror=off` A/B.
2. **Fjordrush temporal throttle** (was every frame) — tier/coarse aware (`0.016`…`0.05` s). Throttle only applies when the **same** camera asks again; split-screen (alternating cameras, shared water uniforms) still re-captures per viewport so `mirrorMatrix` / colour stay correct.
3. **Quality- and weight-scaled RT** on Fjordrush (was always 384 / 640).
4. **Hide more FX** in the mirror (rail sparks, slipstream) so the secondary draw does less shading work.
5. **Skip `setSize`** when RT dimensions are unchanged.

## Methodology

### A. Unit tests (`test/planar-mirror.test.mjs`)

Throttle, zero-weight skip, and hide/restore of listed objects — no GPU required.

### B. Browser pass bench (`tools/bench-render-passes.mjs`)

Pond ready + `grafikk=kvalitet` (mirror eligible). Sample `window.__LOMMEHOPP_MIRROR__` + rAF with mirrors on vs `?mirror=off`.

```bash
npm run build
BENCH_FRAMES=24 BENCH_RUNS=2 node tools/bench-render-passes.mjs
# Hardware GPU:
BENCH_HOST='Apple M5 Pro' BENCH_OUT=docs/render-pass-bench-m5pro.json node tools/bench-render-passes.mjs
```

### C. Existing WebGPU benches

`tools/bench-webgpu.mjs` / `tools/bench-wave-field.mjs` remain the wave + overall frame harnesses (see `docs/webgpu-migration.md`).

## Before / after numbers

### Cloud agent (SwiftShader WebGL backend) — measured

Source: [`docs/render-pass-bench.json`](./render-pass-bench.json) · Pond ready · kvalitet · 12 frames.

| Mode | Median rAF | Mirror renders / s | Notes |
| --- | ---: | ---: | --- |
| mirror-on | **2467 ms** | 0.57 | Soft GL; wall-clock ≫ throttle → capture every draw |
| mirror-off | **2033 ms** | 0 | Same scene, no secondary `render` |
| **Δ** | **~433 ms (~17.5%)** | — | Cost of one full mirror pass per frame on this host |

Throttle skips are **0** here because each frame takes ~2.5 s of game time, so the 46 ms reuse window never applies. On a vsync-locked GPU the same interval skips ~½–⅔ of captures.

### Apple M5 Pro — planar path (historical, pre-SSR-default)

Source: [`docs/render-pass-bench-m5pro.json`](./render-pass-bench-m5pro.json) · Pond ready · kvalitet · 24 frames × 2 runs · Chrome headless (`vendor: apple`, `architecture: metal-3`). Captured while planar mirrors were still the pond default.

| Mode | Median rAF | Planar mirror / s | Notes |
| --- | ---: | ---: | --- |
| planar (then default) | **16.6 ms** | **25** | Vsync-locked 60 Hz; RT 320×180 |
| `?mirror=off` | **16.7 ms** | 0 | Same vsync lock — frame Δ ≈ 0 |
| **Δ** | **~0 ms (vsync)** | — | Planar cost inside 16.7 ms at pond ready on this silicon |

### Apple M5 Pro — SSR default (kvalitet/ultra) · 2026-12-18

Source: [`docs/render-pass-ssr-bench-m5pro.json`](./render-pass-ssr-bench-m5pro.json) · tip after #9 (`8956a7e` / `main`). Planar mirror camera is **not** used on kvalitet/ultra; A/B is SSR-default vs `?mirror=off` (and lav/ytelse has no SSR).

| Mode | Median rAF | Planar renders | Opaque captures | opaqueMs / frame | Notes |
| --- | ---: | ---: | ---: | ---: | --- |
| **SSR default (kvalitet)** | **16.7 ms** | **0** | 40 / 40 frames | ~7.3 ms | `__LOMMEHOPP_SSR__` opaque path |
| SSR default (ultra) | 16.7 ms | 0 | 40 / 40 | ~6.8 ms | Higher opaque scale (~0.85×) |
| lav / ytelse | 16.7 ms | 0 | 0 | 0 | Sky/peaks only; no secondary draw |
| `?mirror=off` (kvalitet) | 16.7 ms | 0 | 0 | 0 | Disables reflection capture |

Idle pond ready stays vsync-bound on M5 Pro for all rows — use `opaqueMs` / pass buckets under load, not rAF Δ.

### Expected on 60 Hz hardware (phone / loaded Fjordrush) — calculated from intervals

| Path | Before | After | Notes |
| --- | --- | --- | --- |
| Pond kvalitet/ultra | planar ~1 / 46 ms | **SSR opaque+depth** (no planar camera) | Default since #9 |
| Fjordrush near-bank | **1 / frame** (2× in split) | ~1 / 33 ms (~30 Hz) solo; **still 2× in split** | Planar throttle from #6; SSR not wired to rush yet |
| Fjordrush RT | 640 edge (desktop) | ≤480 at tier 1; shrinks with weight | fewer pixels shaded |

## Leftovers / risks

| Item | Risk | Suggestion |
| --- | --- | --- |
| Depth-aware SSR / reuse main colour+depth | Visual; WebGPU depth sampling quirks | **Default** on pond for kvalitet/ultra; `?mirror=off` for A/B |
| Static scenery cache for mirrors | Stale reflections when riders / props move | Only cache far banks; keep dynamics live |
| GPU-driven / tighter reflection frustum | Implementation cost; Three layer books | Layers for “mirror-static” vs FX |
| Shadow-map cadence | Shadow swimming if throttled aggressively | Update on sun/rider delta only |
| Temporal mirror ghosting | Visible on ultra-fast pans | Ultra already ~16 ms; keep as-is |
| `?mirror=off` | Debug/bench only — looks flatter | Do not ship as a user setting without copy |

## Swash follow-ups ([Zicore/swash](https://github.com/Zicore/swash), MIT — already credited in `THIRD_PARTY.md`)

Inspiration only; no Swash source is copied. Swash’s water path is the clearest match for Stian’s brief leftovers (reuse colour/depth, analytic surfaces, static bake, drop full-res secondary cameras).

| Swash technique | Where in Swash | Fit for Lommehopp | Priority |
| --- | --- | --- | --- |
| **Screen-space reflection** against the opaque colour + depth (26-step growing march, binary refine, edge fade) | `src/render/common.wgsl` `screen_reflection`; water samples it in `materials/water.wgsl` | Replace planar mirror cameras entirely for near water; keep baked fjord / sky when the ray leaves the picture | **P0** — eliminates the ~17% secondary draw measured here |
| **Opaque “guard” band** — opaque RT larger than the lens so refracted / mirrored rays that bend out of frame still hit bed/banks | `View.guard`, `frame_guard()`, `scene_reach()` | If we SSR/refract from a main colour buffer (pond or lens RT), pad below/sides before the water pass | **P0** with SSR |
| **FarMap** — bake terrain + canopy once at load; SSR falls back to it off-screen | `src/render/FarMap.ts`; flora writes canopy | Extend existing `bakeReflection` / arena statics into a small height+cover map for pond banks & rush shores (dynamics stay live) | **P1** |
| **Frame order:** caustics → shadows → opaque → water on a copy → spray → post | `View.ts` header comment | Pond already draws spray after water conceptually; document/enforce “no FX in mirror source” (this PR’s hide list is the cheap version) | **P1** |
| **Adaptive internal resolution** (GPU-timestamp aware; leave alone when CPU-bound) | Settings + `docs/notes/gpu-load.md` / resolution lab | Pair with existing tier pixel budgets; only step down on sustained GPU pressure | **P2** |
| **Profiler split: simulation vs picture** | Timings UI (`T`) | Extend `__LOMMEHOPP_MIRROR__` / benches to sim (waves) vs picture (opaque + water + lens) for M5 load runs | **P2** |
| Cascaded sun shadows + selective plant casters | `SunShadow.ts`, flora shadow pass | Optional later; Lommehopp’s single directional + mirror `autoUpdate=false` is enough for now | **P3** |

### Implemented in follow-up (`src/gpu/screen-reflection.js`, pond wire-up)

1. **P0 SSR (default on pond kvalitet/ultra):** opaque colour+depth capture with guard band, growing-step TSL march, sky/peaks fallback on miss; skips the planar mirror camera. Soft depth discard after the colour blit (no RT read/write feedback). Lav stays sky/peaks only.
2. **P0 guard band:** pad camera expands the film gate; `makeGuardBlit` crops back to the main framing.
3. **P2 adaptive scale:** opaque RT at ~0.55× (kvalitet) / ~0.85× (ultra) of the drawing buffer.
4. **P2 sim vs picture:** `window.__LOMMEHOPP_PASS__` (`src/gpu/pass-timing.js`) — sim / mirror / opaque / picture CPU buckets for M5 load runs.

Still open: FarMap bake (P1), Fjordrush SSR, GPU-timestamp adaptive resolution, cascaded shadows (P3).

### Adaptive opaque reuse (LOM-13 Slice A + LOM-22 pond wire)

- `src/gpu/reflection-policy.js` — coverage / roughness budgets, motion + lighting invalidation, temporal reuse intervals.
- `src/gpu/screen-reflection.js` — `rebind` / `captureOrReuse` + `createScheduledOpaqueReflection()` helper.
- **Pond wire (LOM-22):** `src/pond/water.js` uses `createScheduledOpaqueReflection` in `drawPicture` so opaque colour+depth can reuse across calm frames; falls back to a full scene render if no capture is available.
- Benches: `__LOMMEHOPP_SSR__.opaqueStats.reuses` + `__LOMMEHOPP_REFLECTION__.stats` (invalidations / reuses).
- Optics: SSR confidence can multiply by LOM-12 `optics.js` Fresnel/GGX in a later pass — water already imports those helpers for the surface BRDF.

## Single-draw view-Z and lens MSAA

The lens (main game, Fjordrush) and pond SSR used to draw the scene twice: colour, then a view-Z pass with override materials. Both now draw once into a two-attachment target (`makeViewZTarget`): colour plus positive linear view-Z in RGBA16F, cleared to the zero sky sentinel.

- Coverage matches the colour pass: alphaTest, `maskNode` and `Discard()` cut both outputs. Raw `fragmentNode` materials (summits, coast, water, banks) get the same MRT struct through a guarded `NodeMaterial.setupOutput` hook.
- Draws without `depthWrite`, with `allowOverride = false`, points, sprites and particle quads output alpha 0. The view-Z attachment blends by source alpha, so they keep the distance underneath. On WebGL this relies on the material's own blending, so an opaque draw with `depthWrite = false` would still write.
- Depth stays a private attachment (Metal LOM-29). Nothing samples a `DepthTexture`.
- Kvalitet/ultra resolve the lens target with 4× MSAA, the same configuration `compactLens` already runs in park, pond and Krasj. At silhouettes the resolved view-Z is the average of both surfaces. Ytelse keeps a single-sample target and canvas MSAA for its direct path.
- GPU cost of the 4× resolve (`?gpuStamp=1`, Apple Silicon, 1280×720, median of three runs of 180 frames): WebGPU main kvalitet 4.8 → 7.5 ms, Fjordrush kvalitet 17.9 → 22.3 ms, Fjordrush ultra 18.6 → 21.2 ms; WebGL about +1.5–2 ms. 2× is not an option on WebGPU: the spec only allows 1 or 4 samples, and three r187 rounds 2 down to 1 (`WebGPUUtils.getSampleCount`).
- The main game, Fjordrush and the pond attach `?gpuStamp=1` timestamps, so `__LOMMEHOPP_PASS__.resolveGpuPassFrame()` reports GPU render time in each.
- The sky dome lives on `SKY_DOME_LAYER`. Captures switch the camera layer mask instead of walking the scene graph each frame.

## Reproduce

```bash
npm test
npm run build
node tools/bench-render-passes.mjs
```
