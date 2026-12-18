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
- **Horizon fog (fixed after #4):** `NodeMaterial` defaults `fog = true` while the old `ShaderMaterial` path defaulted `false`. Scene `FogExp2` then replaced the 5350 m sky dome (and self-fogged ridgelines) with haze colour — clear-day whiteout / missing horizon on devices that paint correctly (including iPhone Safari). Horizon materials now set `fog = false` and keep their baked air / height fog. Migration visual QA used SwiftShader WebGL + M5 benches and did **not** A/B clear-day sky vs production iOS Safari, so this slipped.

## Methodology

### A. Pond wave micro-benchmark (`tools/bench-wave-field.mjs`)

Mirrors issue #1: stationary impulse, 12 groups × 36 steps, medians of per-step ms. CPU includes packing into the RGBA field texture. GPU batched = compute + pack without queue drain between groups; GPU synchronized drains `queue.onSubmittedWorkDone()` after each group.

**Hosts**

1. **Issue #1 baseline (before):** Chrome on Apple M5 Pro — CPU wave path only in the live game; GPU numbers were an experiment.
2. **This PR (after, hardware):** Chrome headless on Apple M5 Pro — adapter `vendor: apple`, `architecture: metal-3` (Metal 4 / 20-core GPU). Primary numbers below.
3. **This PR (after, cloud):** Chrome headless on cloud agent (SwiftShader / software WebGPU). Secondary reference only.

### B. Frame-time sample (`tools/bench-webgpu.mjs` / one-shot pond ready)

Pond ready screen, `graphics=lav`, rAF deltas after boot. On SwiftShader absolute ms are software-bound; native WebGPU ~16.7 ms there coincides with a **black** frame (vsync) and must not be read as a win. On Apple M5 Pro hardware the same ~16.7 ms is a real painted frame (vsync-locked 60 Hz) for both native WebGPU and the WebGL 2 backend.

## Results

### Wave field (ms / step, median) — Apple M5 Pro hardware

| Quality | Cells | Issue #1 CPU (M5 Pro) | This PR CPU (M5 Pro) | This PR GPU batched (M5 Pro) | This PR GPU sync (M5 Pro) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Low | 22 382 | 0.114 | 0.078 | **0.0056** | 0.092 |
| Medium | 39 442 | 0.214 | 0.167 | **0.0056** | 0.089 |
| High | 61 903 | 0.350 | 0.261 | **0.0056** | 0.097 |

Raw JSON: [`docs/webgpu-wave-bench-m5pro.json`](./webgpu-wave-bench-m5pro.json).

**Improved:** GPU batched ≫ CPU at every quality (≈14–47× on M5 Pro when batching). CPU path itself is also slightly faster than the issue #1 M5 Pro baseline. Sync drain is no longer slower than CPU on this silicon (unlike the cloud host).

Cloud SwiftShader reference (same harness): GPU batched ≈0.017–0.019 ms; sync 2.2–6.3 ms — see [`docs/webgpu-wave-bench.json`](./webgpu-wave-bench.json).

### Frame times (Pond ready, lav)

| Host | Backend | Median rAF Δ | Notes |
| --- | --- | ---: | --- |
| **Apple M5 Pro** | WebGPURenderer → **WebGPU** | **16.7 ms** | Real paint; vsync 60 Hz; no GPU errors |
| **Apple M5 Pro** | WebGPURenderer → WebGL 2 | **16.7 ms** | Real paint; same vsync lock |
| Cloud SwiftShader | WebGPURenderer → WebGL 2 | ~2480 ms | Correct image; software GL bound |
| Cloud SwiftShader | WebGPURenderer → WebGPU | ~16.7 ms | Black canvas + GPU errors — **invalid FPS** |

Raw JSON: [`docs/webgpu-bench-m5pro.json`](./webgpu-bench-m5pro.json) (hardware), [`docs/webgpu-bench.json`](./webgpu-bench.json) (cloud).

**Smoke (M5 Pro, `?renderer=webgpu`):** pond / main / rush / park all report `dataset.rendererBackend === "webgpu"` with non-black canvases (rush WS 404 in local smoke is unrelated to rendering).

## How to reproduce

```bash
npm run build
node tools/bench-wave-field.mjs
BENCH_FRAMES=60 BENCH_RUNS=2 RENDERER=webgl,webgpu node tools/bench-webgpu.mjs
```

Requires Chrome with WebGPU (`--enable-unsafe-webgpu` in headless). Override host label with `BENCH_HOST=…`.

### Apple M5 Pro (hardware GPU) — done

Measured on this machine (Chipset Model: Apple M5 Pro, Metal 4, 20 GPU cores). Adapter info from Chrome: `vendor: apple`, `architecture: metal-3`.

```bash
# From a checkout of this branch, with Chrome installed:
BENCH_HOST='Apple M5 Pro' BENCH_OUT=docs/webgpu-wave-bench-m5pro.json node tools/bench-wave-field.mjs
BENCH_HOST='Apple M5 Pro' RENDERER=webgpu,webgl BENCH_OUT=docs/webgpu-bench-m5pro.json node tools/bench-webgpu.mjs
```

Results are folded into the tables above; JSON committed as `docs/webgpu-*-m5pro.json`.

## Recommendation

Ship the NodeMaterial / `WebGPURenderer` migration with **auto → hardware WebGPU, else WebGL backend**. Hardware path is validated on Apple M5 Pro (painted frames + wave compute). Still re-measure full-game median/p95 FPS under load and on iOS/Android before treating native WebGPU as the production default everywhere.
