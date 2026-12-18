# WebGPU migration — methodology and results

Full migration of Lommehopp rendering to Three.js `WebGPURenderer` + NodeMaterials / TSL (GitHub issue [#1](https://github.com/Walgermo/lommehopp/issues/1) as the starting point). One PR covers code + benchmarks.

## What migrated

| Area | Change |
| --- | --- |
| Renderer | All modes (`scene`, pond, rush, park, skistua) boot through `createGameRenderer` (`src/gpu/renderer.js`) |
| Materials | Zero live `ShaderMaterial` / `onBeforeCompile` hooks — ports to NodeMaterials / TSL |
| Pond waves | Optional WebGPU compute path (`src/gpu/wave-field.js`) with CPU fallback; no per-frame readback |
| Preference | `?renderer=webgpu\|webgl\|auto` (+ `localStorage.renderer`). `auto` skips software adapters (SwiftShader, Lavapipe, …) |

## Fallback / known gaps

- **Default path on software adapters:** WebGPURenderer **WebGL 2 backend** (same NodeMaterial graph). Forced `?renderer=webgpu` still selects the native backend for debugging.
- **Native WebGPU on SwiftShader (this cloud VM):** boots but drops `popErrorScope` / `createBuffer(mappedAtCreation)` under full scenes and paints a black canvas. Not treated as a valid “after” FPS win.
- **Visual simplifications** vs old GLSL: some forest wind/bark compile hooks, park landing dents, rush ice atlas sheen, and a few spray/detail paths are approximated in TSL (see `// gap:` comments in source).
- **GPU waves:** used when `renderer.backend.isWebGPUBackend`; otherwise CPU field. Construction failures fall back to CPU.

## Methodology

### A. Pond wave micro-benchmark (`tools/bench-wave-field.mjs`)

Mirrors issue #1: stationary impulse, 12 groups × 36 steps, medians of per-step ms. CPU includes packing into the RGBA field texture. GPU batched = compute + pack without queue drain between groups; GPU synchronized drains `queue.onSubmittedWorkDone()` after each group.

**Hosts**

1. **Issue #1 baseline (before):** Chrome on Apple M5 Pro — CPU wave path only in the live game; GPU numbers were an experiment.
2. **This PR (after):** Chrome headless on cloud agent (WebGPU adapter present; compute path exercised).

### B. Frame-time sample (`tools/bench-webgpu.mjs` / one-shot pond ready)

Pond ready screen, `graphics=lav`, rAF deltas after boot. On SwiftShader absolute ms are software-bound; native WebGPU ~16.7 ms here coincides with a **black** frame (vsync) and must not be read as a win.

## Results

### Wave field (ms / step, median)

| Quality | Cells | Issue #1 CPU (M5 Pro) | This PR CPU | This PR GPU batched | This PR GPU sync |
| --- | ---: | ---: | ---: | ---: | ---: |
| Low | 22 382 | 0.114 | 0.258 | **0.017** | 2.21 |
| Medium | 39 442 | 0.214 | 0.556 | **0.017** | 3.94 |
| High | 61 903 | 0.350 | 0.864 | **0.019** | 6.29 |

Raw JSON: [`docs/webgpu-wave-bench.json`](./webgpu-wave-bench.json).

**Improved:** GPU batched throughput ≫ CPU at every quality (≈15–45× on this host when batching). Matches the issue #1 direction (batched GPU wins; sync/readback eats the gain — we never read back).

**Regressed / caveats:** Absolute CPU ms are higher than M5 Pro (different machine). Synchronized GPU is slower than CPU here (queue drain dominates). Full-scene native WebGPU draw is **not** validated on this SwiftShader host.

### Frame times (Pond ready, lav, SwiftShader)

| Backend | Median rAF Δ | Notes |
| --- | ---: | --- |
| WebGPURenderer → WebGL 2 | ~2480 ms | Correct image; software GL bound |
| WebGPURenderer → WebGPU | ~16.7 ms | Black canvas + GPU errors — **invalid FPS** |

Raw JSON: [`docs/webgpu-bench.json`](./webgpu-bench.json).

## How to reproduce

```bash
npm run build
node tools/bench-wave-field.mjs
BENCH_FRAMES=60 BENCH_RUNS=2 RENDERER=webgl,webgpu node tools/bench-webgpu.mjs
```

Requires Chrome with WebGPU (`--enable-unsafe-webgpu` in headless). Override host label with `BENCH_HOST=…`.

### Apple M5 Pro (hardware GPU)

Issue #1’s CPU baseline was measured on an Apple M5 Pro. Re-run the same harness there to fill the “after” GPU column on real silicon (not SwiftShader):

```bash
# From a checkout of this branch, with Chrome installed:
BENCH_HOST='Apple M5 Pro' BENCH_OUT=docs/webgpu-wave-bench-m5pro.json node tools/bench-wave-field.mjs
BENCH_HOST='Apple M5 Pro' RENDERER=webgpu,webgl BENCH_OUT=docs/webgpu-bench-m5pro.json node tools/bench-webgpu.mjs
```

Commit the `*-m5pro.json` files into this PR and fold the numbers into the table above.

## Recommendation

Ship the NodeMaterial / `WebGPURenderer` migration with **auto → hardware WebGPU, else WebGL backend**. Re-measure full-game median/p95 FPS on a real GPU desktop and on iOS/Android before treating native WebGPU as the production default everywhere.
