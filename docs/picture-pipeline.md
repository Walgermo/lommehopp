# Picture pipeline — one HDR frame for every mode

Every mode now renders scene-linear HDR and goes through the same display transform. This document describes the frame, the per-mode parameters, the realism features that ride on it, and their cost.

## The frame

```
scene draw (one pass, MRT)            RGBA16F colour  +  RGBA16F packed view-Z     (4× MSAA on kvalitet/ultra)
  ├─ screen AO (prev. frame view-Z)    → indirect light of this draw              (src/gpu/screen-ao.js)
  ├─ coverage cut-outs                 needles / hedges, alpha-to-coverage        (src/gpu/cutout.js)
  └─ cascaded sun shadows              3 cascades, constant world-space filter    (src/gpu/sun-shadow.js)
lens pass(es)                          DoF / motion / mist (mode specific), reading view-Z
bloom                                  threshold-free mip chain, mix 3–8 %        (src/gpu/bloom.js)
exposure                               metered gain × mode exposure               (picture.js makeExposureMeter)
display transform                      vignette → Khronos PBR Neutral → grade     (picture.js displayTransform)
output                                 sRGB encode (RenderPipeline output transform)
```

- **HDR targets.** The alpine lens (main game, Fjordrush) and compact-lens (Vannsklie, Triksparken, Krasj, Hytta) both draw into `makeViewZTarget({ type: hdrType(renderer) })`: RGBA16F colour stored linear, plus the packed view-Z attachment. `hdrType` falls back to 8-bit when a WebGL2 device has neither `EXT_color_buffer_float` nor `EXT_color_buffer_half_float` (highlights then clip, everything else works). The alpine lens's separately captured sky is RGBA16F too. Its low-resolution light-shaft target stays 8-bit on purpose: the march can emit non-finite values that unorm storage flushes to zero (a float target showed them as black frames).
- **compact-lens on view-Z.** Focus for the miniature depth of field now comes from the distance (`miniatureDefocus(viewZ)`), exactly like the alpine lens, instead of being smuggled through the colour alpha. That frees the alpha for alpha-to-coverage and gives the AO its distance buffer. The mode's draw callback still renders into `frame`; `withTargetScope` (view-z-mrt.js) switches the MRT, coverage cut-outs and AO on exactly while `frame` is the render target, so the pond's SSR capture, mirrors and shadow maps drawn inside the callback keep the plain state. Transparent draws choose their focus per material, see *Transparents and depth of field* below.
- **One curve: Khronos PBR Neutral** (`T.NeutralToneMapping` / `neutralToneMapping`). Chosen because it is linear through the mid-range (authored albedos and suit colours land where the old identity-below-the-knee film shoulder put them), compresses only the top ~24 % with a hue-preserving shoulder that desaturates to white (sun glints on snow, fire and lamps go to neutral white rather than ACES's yellow/cyan skews) and is an open standard used by Khronos/glTF viewers, Blender, three and filament. ACES-fitted would have regraded every mode (stronger contrast, hue shifts on the saturated suits); AgX desaturates the whole picture.
- **Direct-to-canvas draws** (ytelse in every mode, split-screen Fjordrush, Skistua, Krasj's legacy view) get the identical curve in-material: `withDirectPicture` / `applyRendererPicture` set `renderer.toneMapping = NeutralToneMapping` with the mode's exposure. No extra pass. Differences to the pipeline tiers: no metering (fixed exposure), no bloom, no display-space grade (Fjordrush fjord grade, Hytta desaturation), and transparent draws are tone mapped before blending.

## Per-mode parameters (`PICTURES` in src/gpu/picture.js)

| Mode | Exposure | Meter | Bloom mix | Vignette | Grade |
| --- | --- | --- | --- | --- | --- |
| main (Fjellside, Hoppbakke, Frikjøring) | 1.10 | key 0.495 day / 0.113 night, clamp 0.86–1.22, 35 taps | 3.5 % | 0.21 | — |
| fjordrush | 1.10 | same | 3.5 % | 0.21 | `fjord` (cool toe, warm top, sky band) |
| hytta | 1.38 | fixed | 4 % | 0.42 | contrast 1.3, saturation 0.9 |
| skistua | 1.40 | fixed (direct) | — | — | — |
| pond, park, krasj | 1.12 | fixed | 3 % | — | — |

Exposures were set so each mode's mean and geometric-mean luminance stays within a few percent of the pre-HDR picture in the visual-suite scenes. Hytta and Skistua were on ACES, whose three implementation pre-scales by 1/0.6, hence their higher exposure. Visible shifts that remain (see the before/after images):

- Neutral's small toe (it subtracts up to 0.04 before compression) makes dark conifers and deep shade a little darker and slightly more saturated than the old identity curve.
- Highlights no longer clip in the scene target: bright sky near the sun, sun glints and snow in full sun roll off instead of going flat white; the pond/park/Krasj sky keeps more colour.
- Hytta keeps its ACES-era toe and mid-tone punch through `contrast` (below), not a second curve. Very bright fire still rolls off towards white-orange where ACES skewed it yellow (the curve is hue-preserving by design).

`contrast` (default 1) is the one grading parameter that runs in scene-linear space, before the curve: luminance Y → 0.18 · (Y / 0.18)^k with colour scaled by the same factor (`sceneContrast`), the power-around-mid-grey contrast of UE's colour grading and ACES/OCIO looks, on luminance so a per-channel power does not also saturate everything. Hytta's dim interior was graded on ACES's deep toe; contrast 1.3 with exposure 1.38 brings the visual-suite scenes back within a few percent of the wave-1 reference in mean, geometric mean and 5th percentile (impact: mean 0.0619 vs 0.0619, geometric mean 0.0295 vs 0.0298, local contrast 0.0781 vs 0.0781; the exterior `crest` shot comes out ~8 % darker in the mean with deeper shade). The bloom mix went from 8 % to 4 %: at 8 % the threshold-free mix lifted every dark pixel by the blurred average of the room.

## The miniature lens (src/long-lens.js, src/gpu/miniature.js, src/gpu/bokeh.js)

The player steers a 12 cm toy, and the picture should look like a photograph of one.

- **Field.** Shots are composed with a wide field so the course reads ahead. `longLens()` then moves the finished camera back along its own sightline and narrows the field by the same factor (at most 1.8), holding the toy at the same film point and size: 70° becomes about 44° (30 mm on full frame), and the scenery closes in behind the toy. `clearTerrain()` lifts the moved eye over the ground. First person, the ski-mounted replay shot, results, photo mode, Triksparken (already 43°) and Hytta (walls close behind the lens) keep their distance. Krasj steps back less indoors.
- **Circle of confusion.** `miniatureCoC()` is signed: negative in front of the focus, positive behind. The sharp band reaches 1 unit (8 cm) each way, and the largest radius is 3 % of the picture height, about a 50 mm lens at f/2.8 on a model at arm's length. Chase shots use 1.8 % and close the iris by a quarter at full speed, so the line ahead stays readable.
- **The route stays in focus.** While the player steers from behind, `routeBlur()` keeps 16 % of the real blur on everything from the toy to 1.8 s ahead (18–75 units), then lets it grow to the full amount at 2.4 times that distance. Slope, lips, gates and trees stay legible; the foreground and the backdrop carry the miniature look. Triksparken, seen from the side, holds a fixed 9 units; Hytta holds the room until the first thing breaks. Photo, replay, crash and result shots use the plain lens (`ahead` = 0), and `pullRoute()` racks between the two in about half a second.
- **Gather.** `makeBokeh()` is the half-resolution near/far gather of Jimenez 2014: a prefilter with Karis weights, a tile maximum of the near radius with one tile of dilation, a far gather that rejects samples whose own blur does not reach the pixel, and a near gather with coverage. A blurred post spreads over the sharp toy behind it and loses its own hard edge; the toy never bleeds into the blurred mountain. 28, 36 and 60 samples for a paused ytelse frame, kvalitet and ultra (18 and 44 in a chase shot on the solo courses), and never more than the disc has texels. A motion streak shorter than the blur already there is skipped. The sky is read only where it shows, and a pixel's neighbours only beside a silhouette. Five passes and three RGBA16F half-resolution targets, about 5.6 MB at 1280×720. Motion blur averages the focused picture afterwards.
- **Distance precision.** View-Z is stored as a coarse half float plus the exact remainder (`splitDistance()`). A single half float stepped by 4–8 mm at the chase distance, which tilted the normals the AO reconstructs and wove a pattern into shaded snow.

## The crash camera (src/crash-camera.js)

What the toy hits directs the shot and decides how the camera shakes. It is presentation only: a pure
function of the time since the hit, so pauses, seeks and replays agree and scores are untouched.

- **Shots** (`directCrash`): keyed moves per obstacle for the falls where the skier has no control. Fjellside,
  Frikjøring and Hoppbakke use pine, rock, slide, drift and landing; Fjordrush adds cabin, fence, flask, mug,
  fruit and rider, and names the obstacle from the course (`src/rush/crash-kind.js`), since the room only
  sends that a skier fell.
- **Knocks** (`knock`, `knocks`): one damped shake per material. Krasj and Hytta, where the skier keeps going,
  use only these, summed and softly limited.
- **Hit stop** (`fallClock`): the film of a solo fall freezes for 70 to 150 ms and is back on the plain clock
  within a second. The fall takes the same steps as before.
- Vannsklie and Triksparken keep their own short moves in `pond/camera.js` and `park/view.js`.
- Reduced motion holds one still shot, with no shake, roll, freeze or snow on the lens.

## Transparents and depth of field (src/gpu/transparent-focus.js)

Opaque draws own view-Z, so they are blurred by their own distance. A transparent draw writes none; left alone it takes the focus of what is behind it, and a flame in front of the far wall dissolves into the wall's blur. Each transparent material can choose, through one flag, `transparentFocus(material, pass)`:

| pass | mechanism | as in | used for |
| --- | --- | --- | --- |
| `'after-dof'` (default of the helper) | drawn into a third, premultiplied attachment of the same MRT draw (One / OneMinusSrcAlpha; additive draws add colour and no coverage), composited over the blurred frame after depth of field and before bloom, meter and curve | Unreal's separate translucency / "After DOF" translucency pass, HDRP's after-post-process transparents | flame tongues, embers and lamp halos, fireworks, chimney sparks, Hytta spray and glass shards; Krasj powder, glints and glass shards; Triksparken powder and bank halos; Vannsklie droplets and spray sheet |
| `'own'` | writes its distance into view-Z weighted by its alpha (dst = z·a + dst·(1−a)) | HDRP's transparent depth postpass (alpha-weighted instead of thresholded) | Hytta casement and table glass, Krasj shop windows, the Vannsklie water surface |
| unset | focus of what is behind | — | smoke, haze, contact shadows, snowfall |

The scene depth buffer still occludes after-DOF effects. As in those engines the two passes do not sort with each other (an unflagged transparent in front of an after-DOF effect does not dim it); flag both alike where that matters. The layer needs per-attachment blending: WebGPU always, WebGL2 with `OES_draw_buffers_indexed`; without it the target has no layer and `'after-dof'` falls back to `'own'`. Only targets that opt in (`makeViewZTarget({ transparents, translucency })`, i.e. compact-lens) change; the alpine lens, the pond's SSR capture, mirrors, shadow maps and ytelse's direct path draw every material as before. Cost: one more RGBA16F attachment on the 4× MSAA compact target (+29.5 MB multisampled, +7.4 MB resolve at 1280×720) and one texture read in the final pass.

The circle of confusion did not change between the first two waves: wave 1 stored `1 − miniatureDefocus(viewZ)` per opaque pixel in the colour alpha, wave 2 computes the same function from view-Z. The visible differences were the transparents only: in wave 1 additive draws added their alpha to that focus value (Additive blending's alpha is One/One), so flames and embers were drawn sharp, by accident rather than design. The two soft orange discs in the wave-1 `hytta-lip` frame came from the same accident: they disappear in a wave-1 build when only the ember batch's alpha is zeroed (its colour unchanged), so they were not lamp bokeh but focus-alpha artefacts of the fireplace embers and are not reproduced.

## Bloom (src/gpu/bloom.js)

Jimenez 2014 ("Next Generation Post Processing in Call of Duty: Advanced Warfare"), as in UE/HDRP/Godot: 13-tap downsample with a Karis average on the first level (no firefly flicker from single glint pixels), 3×3 tent upsample, every level weighted equally and normalised, then `mix(scene, bloom, strength)` before exposure. No threshold: everything scatters a little and only HDR values above 1 make it visible. It replaces the alpine lens's 10-tap pseudo-bloom inside the shafts pass and Hytta's thresholded `BloomNode`. On kvalitet and ultra; off on ytelse.

## AO (src/gpu/screen-ao.js)

Half-resolution estimate from the previous frame's view-Z, depth-aware blur, reprojected into the lit pass and applied to indirect light only. Retuned so contact reads: radius 1.1 m (world units), linear range falloff (nothing past the radius: no halos round near silhouettes), smaller distance bias with a two-texel normal baseline (half-float view-Z otherwise striped grazing snow), strength 2.0/2.1, and the Jimenez 2016 multi-bounce approximation with the receiver albedo capped at a typical occluder albedo (0.6), because snow next to a trunk, boot or crate is occluded by something far darker than itself. Now also in the compact modes.

## Shadows (src/gpu/sun-shadow.js)

Kvalitet has three cascades (splits 0.16/0.45/1 of 64 units: ≈0.95, 2.7 and 6.0 cm texels) instead of two (1.5 and 6.7 cm); the old single map was 3.7 cm over ±38 units centred 16 units ahead. Each cascade's PCF radius is chosen for the same world-space blur as the single map (`cascadeRadius`), so the far cascade no longer widens the penumbra with its texel size. Ultra keeps 3 cascades to 110 units.

## Snow and foliage (src/gpu/surface-lighting.js)

- `SnowLightingModel` (alpine piste): normalised wrap diffuse (Green 2004, w = 0.12 to keep the wind-ridge relief) instead of Lambert; glints, wet glaze, ice GGX and the powder forward-scatter evaluated per light with the light's shadowed radiance (previously unshadowed emissive, the same in sun and overcast); sky-lit rim/bank tints as indirect light under the AO; the emissive "sky fill in shade" that double-counted the hemisphere light is removed. Glints get a soft HDR ceiling of 4 instead of the old in-material shoulder, so they bloom.
- `FoliageLightingModel` (forest boughs): Lambert plus two-sided diffuse transmission (22 % of the albedo out of the far side).

## Cost per tier (1280×720 drawing buffer)

| | ytelse | kvalitet | ultra |
| --- | --- | --- | --- |
| Display transform | in-material, 0 passes | in the existing final pass | same |
| Bloom | — | 11 passes (first at ½ res), 2.45 MB | same |
| Meter (alpine lens) | — | 1 pass to 1×1 (was 8-bit, now RGBA16F) | same |
| HDR colour (alpine lens scene, 4× MSAA) | — (direct path) | +14.7 MB multisampled + 3.7 MB resolve vs 8-bit | same |
| HDR sky (alpine) | — | +3.7 MB | same |
| compact-lens view-Z attachment (colour was already RGBA16F) | — | +29.5 MB multisampled + 7.4 MB resolve | same |
| Screen AO in compact modes | — | 2 half-res passes, 3.7 MB | same |
| Third sun cascade (main game) | — | +1 shadow pass, +16.8 MB (2048²×4 B) | unchanged |

CPU-side frame cost on SwiftShader: see the uplift report (`tools/bench-run.mjs`, software rendering, relative numbers only).

## Not verified here

Everything above was captured on the WebGL backend with SwiftShader. WebGPU (RGBA16F MRT with MSAA, the target-following MRT switch inside compact-lens, CSM per-cascade radius) is unverified on real hardware; Metal's LOM-29 rule (no DepthTexture sampling) is respected throughout.
