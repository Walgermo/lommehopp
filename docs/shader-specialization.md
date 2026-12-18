# Shader specialization (LOM-12)

Compile-time material variants for WebGPU / TSL — strip dead reflection and mode paths without multiplying weather × tier × pass combinatorially.

## Pond water reflection (`src/pond/water.js`)

| Mode | When | Graph |
| --- | --- | --- |
| `ssr` | `kvalitet` / `ultra` (default) | Opaque capture + 22-step screen-space march |
| `sky` | `ytelse` or `?mirror=off` | Baked peaks + buoy paint only |

`pondWaterReflectionMode(tier)` selects the mode at material create. One session compiles **one** graph (cap: 2 live variants). Exposes `window.__LOMMEHOPP_WATER__`.

## Shared optics (`src/gpu/optics.js`)

TSL ports of [shader-skills](https://github.com/gokayfem/shader-skills) water/shading helpers (MIT — see `NOTICE.txt`):

- `fresnelDielectric` — exact unpolarized Fresnel  
- `specularGGX` — Filament-style microfacet sun glitter  
- `beerTransmittance` — Beer–Lambert RGB  

Other lighting tasks (LOM-13/17) should **import** these, not fork Fresnel/GGX.

## Piste marks (`src/alpine-materials.js`)

Jump inrun paint and race-gate checker are omitted from freeride / free materials at build time.

## Bench

```bash
npm run build
# Claim GPU fleet slot first (see Project lighting-upgrade-coordination.md)
node tools/bench-shader-variants.mjs
```

Compares existing presets only — does not lower resolution or kill effects.
