# Baked GI (LOM-14) — stadium irradiance probes

Bake vs real-time on this repo: stadium wood uses this offline SH bake; sun, lamps, SSR/planar water, and night spray bounce stay real-time. Full-mountain lightmaps are not in this pass.

Multi-bounce **diffuse** irradiance for the hoppbakke stadium wood kit.

| Knob | Value |
|------|--------|
| Default | **On** for `kvalitet` / `ultra` (same for everyone — no lasting opt-in) |
| Lighter tier | Off on `ytelse` / lav |
| Debug escape | `?gi=0` only (temporary); `?gi=1` forces on even on ytelse |
| Module | `src/gi/` |
| Integration | `src/stadium.js` when GI enabled; registers `setBakeHemiCut` so `balanceSunSky` scales hemi by `hemiWithBake` |

| Specular | untouched (`toy-reflection` / LOM-13) |

## Technique

1. Collect AABB occluders from stadium beams/pins.
2. Build 6 face patches per AABB + a snow ground slab (albedo ~0.86–0.98 from glsl-studies snow/ice).
3. Jacobi radiosity with shader-skills [`diffusePatchWeight`](https://github.com/gokayfem/shader-skills/blob/main/skills/shader-art-coding/glsl/shading.glsl) + [`hemisphereLight`](https://github.com/gokayfem/shader-skills/blob/main/skills/shader-art-coding/glsl/shading.glsl).
4. Project gathered radiance into SH L0+L1; invalidate probes inside solids (leak reject).
5. Apply as diffuse-only emissive fill (`DIELECTRIC_DIFFUSE_RESIDUAL` ≈ 0.96 for GGX headroom).

## Capture bookmarks (CPU plan; GPU bench later)

`src/gi/capture-bookmarks.js` → `giCapturePlan()` lists matched default (GI on) vs `?gi=0` control queries. **Do not** run GPU benches without the fleet claim protocol in Project `docs/lighting-upgrade-coordination.md`.

## Tests

```sh
node --test test/irradiance.test.mjs
```
