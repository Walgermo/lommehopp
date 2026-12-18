# Render-pass audit — redundant scene draws

Goal: cut repeated full-scene work from planar reflections, wet-floor / refraction paths, shadow maps, and secondary cameras — without changing gameplay or scoring.

## Pass inventory (after WebGPU migration)

| Pass | Where | Full scene? | Notes |
| --- | --- | --- | --- |
| Main colour | `scene` / pond / rush / park `draw` | Yes | Primary camera |
| Planar water mirror | `src/pond/water.js`, `src/rush/water.js` via `src/gpu/planar-mirror.js` | **Yes** | Reflected camera + Y-clip; shadows off for the pass |
| Fjord backdrop | `src/alpine.js` `bakeReflection` | No | Baked `DataTexture` (analytic / precompute) |
| Water refraction / wet bed | Pond & rush water TSL | No | `refract` + bed / caustic sampling — no second camera |
| Toy / ski “wet” reflection | `src/toy-reflection.js` | No | Hemisphere probe, not a scene re-draw |
| Shadow maps | Directional / spot lights | Geometry subset | Disabled during mirror; still update on the main pass |
| Lens stack | `src/lens.js` | No (after scene) | Shafts + exposure meter + film quads; tier 0 skips |
| Split-screen | `src/rush/view.js` `drawSplit` | **2× main** | Forces lens tier 0; previously also 2× mirror |

## What was already good

- Pond mirror: temporal reuse (`0.012` / `0.046` s), RT capped (320 / 544), spray+water hidden, `shadowMap.autoUpdate = false`.
- Distant fjord banks: baked reflection map (no live camera).
- Refraction / pond floor: analytic — not a secondary render.
- Ready-screen draw gate (~40 ms) already limits idle main-pass rate.

## Concrete reductions (this PR)

1. **Shared `makePlanarMirrorPass`** — one implementation for pond + Fjordrush; stats for benches; `?mirror=off` A/B.
2. **Fjordrush temporal throttle** (was every frame) — tier/coarse aware (`0.016`…`0.05` s). Split-screen’s second camera reuses the first capture in the same tick.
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

### Expected on 60 Hz hardware (M5 Pro / phone) — calculated from intervals

| Path | Before | After (kvalitet / desktop) | Mirror draws saved |
| --- | --- | --- | --- |
| Pond mirror | already ~1 / 46 ms | unchanged cadence; shared helper | — |
| Fjordrush near-bank | **1 / frame** (2× in split) | ~1 / 33 ms (~30 Hz); **1× in split** | ~45% solo; **~70%+** split |
| Fjordrush RT | 640 edge (desktop) | ≤480 at tier 1; shrinks with weight | fewer pixels shaded |

Re-run `tools/bench-render-passes.mjs` on Apple M5 Pro to replace the calculated row with measured medians (vsync may clamp both sides near 16.7 ms; use mirror renders/s + GPU frame time under load).

## Leftovers / risks

| Item | Risk | Suggestion |
| --- | --- | --- |
| Depth-aware SSR / reuse main colour+depth | Visual; WebGPU depth sampling quirks | Prototype behind a flag after M5 numbers |
| Static scenery cache for mirrors | Stale reflections when riders / props move | Only cache far banks; keep dynamics live |
| GPU-driven / tighter reflection frustum | Implementation cost; Three layer books | Layers for “mirror-static” vs FX |
| Shadow-map cadence | Shadow swimming if throttled aggressively | Update on sun/rider delta only |
| Temporal mirror ghosting | Visible on ultra-fast pans | Ultra already ~16 ms; keep as-is |
| `?mirror=off` | Debug/bench only — looks flatter | Do not ship as a user setting without copy |

## Reproduce

```bash
npm test
npm run build
node tools/bench-render-passes.mjs
```
