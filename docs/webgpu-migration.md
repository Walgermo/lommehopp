# WebGPU migration — methodology and results

Full migration of Lommehopp rendering to Three.js `WebGPURenderer` + NodeMaterials / TSL (GitHub issue [#1](https://github.com/Walgermo/lommehopp/issues/1) as the starting point).

## What migrated

| Area | Change |
| --- | --- |
| Renderer | All modes (`scene`, pond, rush, park, skistua) boot through `createGameRenderer` (`src/gpu/renderer.js`) |
| Materials | Zero live `ShaderMaterial` / `onBeforeCompile` hooks — ports to NodeMaterials / TSL |
| Pond waves | Optional WebGPU compute path (`src/gpu/wave-field.js`) with CPU fallback; no per-frame readback |
| Preference | `?renderer=webgpu\|webgl\|auto` (+ `localStorage.renderer`). `auto` skips software adapters (SwiftShader, Lavapipe, …) |

## Visual regression checks

Use Chrome with a hardware WebGPU adapter. All scores and local split-screen rooms in these checks are disposable.

```bash
npm test
npm run test:gpu
npm run test:rendering
BENCH_OUT=artifacts/waves.json node tools/bench-wave-field.mjs
BENCH_TIER=kvalitet BENCH_RUNS=2 BENCH_FRAMES=120 BENCH_OUT=artifacts/pond.json node tools/bench-webgpu.mjs
```

- `test:gpu` exercises individual materials, packed depth, mirrors, particle coverage, tree clearance, recovery and lighting. The wave benchmark compares the production GPU texture with the CPU solver across all three tiers before timing.
- `test:rendering` builds the game and saves frames plus a JSON report under `artifacts/rendering`. Use `RENDER_OUT` for a separate comparison directory. Check the requested backend and tier, direct sky in both halves of split-screen, takeoff paint and shader diagnostics. Inspect the other scenes visually, including the wet wake and the small portrait viewport. Live multiplayer frames can differ in timing.
- The active pond benchmark measures browser intervals between draws during a straight skim. It checks the actual backend and tier and reports the tick range and sample count per run. Valid tiers are `ytelse`, `kvalitet` and `ultra`. It cannot isolate GPU execution time.
- Auto mode checks a real offscreen pixel on the initialized device before claiming the canvas. Failed probes fall back to WebGL 2 for the tab. Device loss offers an explicit restart because a new canvas is needed. The restart discards the current run. The harness injects a failed read and simulated WebGPU loss and requests WebGL context loss.
- Desktop portrait emulation does not cover hardware limits or Safari and Android drivers. Check those devices before drawing mobile performance conclusions.

## Original migration measurements

The following measurements predate the visual fixes. The old ready-screen benchmark sampled idle callbacks. Its `lav` setting was unrecognized and selected the desktop default. The original wave benchmark used different grid dimensions and a separate kernel. Preserve these tables only as historical evidence.

### Original methodology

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
