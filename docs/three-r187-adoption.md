# Three.js r187 adoption (LOM-21)

**Version:** `three@0.187.0` (= GitHub release [r187](https://github.com/mrdoob/three.js/releases/tag/r187), latest on npm as of 2026-12-18)  
**Branch / PR:** stacks into `cursor/lighting-upgrade-4f58`  
**Migration guide:** [186 → 187](https://github.com/mrdoob/three.js/wiki/Migration-Guide#186--187)

Lommehopp was already on the latest release. This change **adopts** r187 WebGPU / TSL / lighting APIs and migrates deprecated paths — it does not invent a newer revision.

## Adopted

| API / feature | Where | Notes |
| --- | --- | --- |
| `REVISION` on canvas + `describeRenderer()` | `src/gpu/renderer.js` | `dataset.threeRevision` |
| `reversedDepthBuffer` (opt-in) | `createGameRenderer` via `?reversedDepth=1` | Better far/near precision; SSR uses r187 depth helpers |
| `trackTimestamp` (opt-in) | `?gpuStamp=1` | Timestamp Query for honest GPU benches |
| `compileAsync` / `StandardDrawingPipeline` | `warmCompile()`; pond boots it | Parallel pipeline compile (r187) |
| `resolveTimestampsAsync` | `src/gpu/pass-timing.js` | Fills `gpuRenderMs` when stamps attached |
| `isBackgroundDepth` | `src/gpu/screen-reflection.js` | Replaces hardcoded `0.0001` / `0.9999` depth cuts |
| `perspectiveDepthToViewZ` (reversed-aware) | SSR march (unchanged call; r187 impl) | Already handles reversed depth |
| `iridescenceThicknessMinimum` / `Maximum` | `src/skistua/equipment.js` | Replaces deprecated `iridescenceThicknessRange` |
| `MeshPhysicalNodeMaterial` | Skistua Aurora goggles | Native NodeMaterial path (no classic→proxy) |
| Curated addon surface | `src/gpu/three-addons.js` | Re-exports SSRNode, SSGI, GTAO, TRAA, Bloom, lensDirt, SpecularHelpers |
| `CSMShadowNode` | `src/gpu/sun-shadow.js`, main game kvalitet/ultra | Custom splits, bound to the main camera; works on the WebGL backend |
| `builder.context.getAO` | `src/gpu/screen-ao.js` | Screen AO multiplies indirect light only; estimated from packed view-Z instead of `GTAONode` (which needs a sampled depth texture, LOM-29) |

## Skipped (with reason)

| Feature | Why skipped |
| --- | --- |
| Full `SSRNode` as pond default | Custom Swash-inspired opaque+guard SSR already default for kvalitet/ultra; swapping would fight LOM-13/22 water work and need MRT normals/roughness |
| Stochastic GGX SSRNode lobe | Needs metalness/roughness/F0 MRT + temporal denoise; staged via `three-addons.js` for LOM-13 follow-up |
| `SSGINode` / official GTAO as film AO | Lens shutter already has a cheap AO loop; GTAO needs normals RT and would change lav budgets |
| `TRAANode` / `TAAUNode` | Needs a sampled depth texture (Metal LOM-29), velocity history and camera jitter that the shutter's reprojection, sun and subject maths would have to undo. Kvalitet/ultra use 4× MSAA in the lens target instead (see render-pass-audit.md) |
| `lensDirt` in shutter | No dirt atlas asset yet; bloom stays the lightweight radial loop |
| `VisibilityBufferDrawingPipeline` / meshlets | Experimental; no meshlet content pipeline |
| `ClusteredLighting` / `LightProbeGrid` / VXGI / LightMapper | Owned by LOM-14/15/16 GI stacks — do not double-count |
| Default-on `reversedDepthBuffer` | Opt-in until LOM-19 A/B signs off; lens sun/AO depth math still uses classic far-plane assumptions in places |
| PMREM cube-RT change | Automatic in r187; no app code — materials may look slightly different (accepted) |
| `CustomLight.registerNode` | No custom light nodes in-tree |

## Presets / lav

- Graphics tiers (`ytelse` / `kvalitet` / `ultra`) unchanged — no silent res or effect cuts.
- Lav still skips pond SSR (`screenReflectionEnabled(0) === false`).
- New flags are **opt-in URL/localStorage only**.

## How to exercise

```bash
# Confirm revision
# canvas.dataset.threeRevision === "187"

# Optional depth precision (after visual QA)
?reversedDepth=1

# Optional GPU timestamps (serialize with fleet GPU-BENCH claim)
?gpuStamp=1
# then: await window.__LOMMEHOPP_PASS__.resolveGpuPassFrame()
```

## Honest benches

GPU-heavy A/B was **not** run in this PR (fleet GPU-BENCH slot held by another LOM task). Unit tests cover flags, pass-timing hooks, SSR enablement, and opaque capture. Hardware FPS / pass-timing re-bench belongs with LOM-19 after stacks land.
