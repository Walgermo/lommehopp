# Picture pipeline — one look across modes

The *picture stage* turns scene radiance into display values: exposure, tone curve, vignette and grade. It now lives in one module, `src/gpu/picture.js`, with a per-mode parameter table (`PICTURES`). This document lists what each mode does today, what is shared, and what a full unification still needs.

## Shared now

| Piece | Where | Used by |
| --- | --- | --- |
| `PICTURES[mode]` (curve family, knee, vignette, grade, exposure) | `src/gpu/picture.js` | all modes (table); lens, Hytta, Skistua read it |
| `filmShoulder(col, knee)` — identity below the knee, exponential shoulder with unit slope at the knee | `picture.js` | lens (main game, Fjordrush) |
| `filmVignette(col, clip, amount, focal)` — (f / (f + r²))² fall-off | `picture.js` | lens |
| `fjordGrade(col, st)` — bright-sky band, local contrast, cool toe, warm top | `picture.js` | Fjordrush (lens `fjordFilm`) |
| `applyRendererPicture(renderer, mode)` — renderer tone mapping from the table | `picture.js` | Hytta (ACES 1.0), Skistua (ACES 1.04) |

The extraction is a drop-in: the lens produces the same pixels as before (same constants, same evaluation order; checked with a base-vs-branch capture, see below), and Hytta/Skistua set the same renderer state as before.

## Per mode: what still differs

| Mode | Exposure | Tone curve | Vignette / grade | Colour target | Notes |
| --- | --- | --- | --- | --- | --- |
| Main game (Fjellside, Hoppbakke, Frikjøring) | Metered (5×7 log-luminance taps, temporal adaptation, clamp 0.86–1.22) | `film` shoulder at 0.84 | `filmVignette` 0.21; no grade | sRGB 8-bit MSAA lens target (kvalitet/ultra), sky composited separately | Ytelse direct path (intensity 0, not paused) has **no** tone stage at all: the canvas gets clipped linear output |
| Fjordrush | Same meter | Same shoulder | Same vignette + `fjordGrade` | Same lens target | Split screen forces lens tier 0, i.e. no tone stage |
| Hytta | Fixed (`toneMappingExposure` 1) | ACES Filmic (renderer) | `cabinLens` finish: bloom (BloomNode), 8.6 % desaturation, vignette 0.27 | compact-lens HalfFloat MSAA | Bloom before ACES (correct order) |
| Skistua | Fixed 1.04 | ACES Filmic (renderer) | None | Canvas MSAA | Studio scene, no lens |
| Vannsklie (pond) | Fixed (lights balanced by hand) | None | compact-lens DoF only | compact-lens HalfFloat MSAA (kvalitet/ultra) | HDR values above 1 clip hard |
| Triksparken (park) | Fixed | None | compact-lens DoF only | compact-lens HalfFloat MSAA | Same as pond |
| Krasj | Fixed | None | compact-lens DoF only | compact-lens HalfFloat MSAA | Same as pond |

So there are three families: the metered film curve (lens), ACES (Hytta, Skistua) and *no curve* (pond, park, Krasj). The no-curve modes are the biggest gap for realism: sun glints and snow above 1.0 clip to flat white and there is no exposure control between weather presets.

## What a full unification needs

1. **One curve.** Pick a single display transform for every mode. Options: keep the lens shoulder (cheap, already tuned for snow; not hue-preserving at the top), or move everyone to AgX/ACES via the renderer (hue shifts in saturated suits; the lens would have to stop clipping at its shoulder first). Whichever is chosen, `PICTURES` gets one `curve` and per-mode `exposure` only.
2. **HDR colour targets everywhere.** The lens scene target is sRGB 8-bit (`makeViewZTarget` default `colorSpace`), so values above 1 are lost before the shoulder; compact-lens already uses HalfFloat. Moving the lens to HalfFloat costs 2× colour memory (4× MSAA: 1280×720 → +14.7 MB) and needs a re-tune of the shoulder knee and the meter (it currently meters clipped values).
3. **Metering in compact-lens.** Pond, park and Krasj need the lens meter (`meterFragment`: 35 taps into a 1×1 target, ping-pong history). It only reads the resolved colour, so it can move into `picture.js` as `makeExposureMeter(renderer, colourTexture)` and be called from `compactLens.draw` before `film.render()`.
4. **The tone stage inside compact-lens.** `compactLens`'s film quad ends in `vec4(coating ? coating.finish(rgb, st) : rgb, 1)`; adding `filmShoulder(filmVignette(rgb * gain))` there (or ACES for Hytta, removing the renderer tone mapping) puts every mode on the same stage. Hytta's `cabinLens` bloom must stay *before* the curve.
5. **Ytelse direct path.** The main game's ytelse/no-blur path renders straight to the canvas and skips the picture stage. A unified look on ytelse needs either the lens at tier 0 always (one extra full-screen pass) or `renderer.toneMapping` set to a curve matching `filmShoulder` for that path.
6. **One grade table.** `fjordGrade` and `cabinLens`'s desaturation/vignette are per-mode grades; they become `PICTURES[mode].grade` entries applied by the same function.

## Related realism building blocks (kvalitet/ultra)

Tier flags live in `renderFeatures()` in `src/graphics.js`; ytelse keeps all of them off. `?realism=-cutout,-ao,-cascades` switches single features off for A/B captures.

| Feature | Module | Modes today | Extra full-screen passes | Extra memory (1280×720 buffer) |
| --- | --- | --- | --- | --- |
| Alpha-to-coverage cut-outs (derivative-sharpened, mip-compensated) | `src/gpu/cutout.js` | Needle materials in every mode (forestKit, Hytta firs); coverage edges where the lens target is multisampled (main game, Fjordrush on kvalitet/ultra); classic alpha test elsewhere | 0 | 0 (uses the existing 4× MSAA lens target) |
| Screen AO on indirect light | `src/gpu/screen-ao.js` | Main game, Fjordrush (lens) | 2 at half resolution (estimate 11/17 taps kvalitet/ultra, 16-tap depth-aware blur); replaces the 6/12-tap full-resolution shutter AO | 2 × RGBA16F half-res = 3.7 MB; lit pass +4 taps per opaque lit fragment |
| Cascaded sun shadows | `src/gpu/sun-shadow.js` | Main game | +1 shadow-map pass (kvalitet, 2 cascades), +2 (ultra, 3 cascades) | kvalitet 2×2048² vs 1×2048²: +16.8 MB (phones 2×1536²: +9.4 MB); ultra 3×2048² vs 1×3072²: +12.6 MB |

### Why compact-lens modes do not get coverage cut-outs or screen AO yet

compact-lens stores the focus mask in the colour alpha (`getOutput` override) and has no view-Z attachment. Alpha-to-coverage reads that alpha, so a coverage cut-out would turn the focus value into coverage, and screen AO needs a distance buffer. Both become available once compact-lens draws into `makeViewZTarget` (as the lens does) and derives the focus mask from view-Z in its film quad. That is the same change that item 3 above needs, so it belongs with the unification work.
