# Performance: measuring and keeping frames smooth

This page explains the shared performance mechanisms in `src/gpu/` and the
tools that measure them. **Every number committed from the cloud agent comes
from SwiftShader, Chrome's software renderer on a shared 4-core container
with other jobs running. It rasterises on the CPU, so absolute times say
nothing about a real GPU, and run-to-run noise is large. Use them only to
compare two builds measured on the same machine in the same session.**
Allocation counts and compile counts are deterministic enough to compare
anywhere.

## Mechanisms

| What                          | Where                                                        | Used by                                                                                                           |
| ----------------------------- | ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| Quality tiers, pixel budgets  | `src/graphics.js`, `src/gpu/view-policy.js`                  | all modes                                                                                                         |
| Adaptive resolution           | `src/gpu/frame-budget.js`                                    | all modes                                                                                                         |
| **Shader / pipeline warm-up** | `src/gpu/prewarm.js`                                         | main game, Krasj, Hytta, Vannsklie, Triksparken, Skistua (`prewarm`); Fjordrush (`withReveal` on a new course)    |
| **Shadow-map update policy**  | `src/gpu/shadow-policy.js`                                   | main game, Fjordrush, Triksparken, Krasj (+ legacy), Hytta. Vannsklie and Skistua keep their own static-map rules |
| Compile counters              | `src/gpu/compile-stats.js` (`window.__LOMMEHOPP_COMPILES__`) | every renderer                                                                                                    |
| In-page benchmark             | `src/gpu/bench.js` (`?bench=1`)                              | every renderer                                                                                                    |
| Allocation-free normals       | `src/gpu/fast-normals.js`                                    | flags (`cloth.js`), landing mesh, Skistua scarf                                                                   |
| GPU timestamps                | `?gpuStamp=1`, `src/gpu/pass-timing.js`                      | WebGPU only                                                                                                       |
| **Asset manager**             | `src/core/assets.js` (`window.__LOMMEHOPP_ASSETS__`)         | every model, texture, sound effect and music track in every mode                                                  |
| **Asset build**               | `tools/build-assets.mjs` (`npm run assets`)                  | every GLB in `public/`, music, KTX2 textures (when `toktx` is installed)                                          |

### Asset manager (`src/core/assets.js`)

One cache for the page, keyed by URL, the way engine resource managers and
the usual web loaders work:

- **one request per URL**: concurrent and repeated loads share the in-flight
  promise and the parsed result (`model()` returns a shared glTF: clone what
  you edit, or ask for `{ private: true }` to get your own parse of the shared
  download);
- **priorities**: `critical` (the player's own rider) > `high` (what the
  loading state waits for) > `normal` > `low` (sound effects, optional
  scenery). At most 6 downloads at once, the browser's `fetch` priority hint
  set to match, and `low` waits while anything `critical`/`high` is in flight;
- **abortable**: a load takes an `AbortSignal`; the shared download is
  cancelled once every caller still waiting for it has aborted;
- **progress**: `assets.progress` (`loaded`, `total`, `active`, `queued`, ...)
  and `onProgress(fn)` for loading UI;
- **lifetime**: loads made with `{ scope }` (`assets.scope('mode')`) are
  released together; an entry whose last owner released it is disposed
  (geometry, materials, textures, ImageBitmaps) and evicted. Loads without a
  scope live for the page (every mode is its own page, so a mode exit is a
  page unload);
- **models**: one GLTFLoader with the meshopt decoder (WASM embedded in its
  JS). Quantised attributes are restored to plain float32 by default, so CPU
  code that merges, measures or edits kit geometry sees exactly what it saw
  before compression; KTX2 textures inside a glTF load the transcoder first;
- **textures**: `texture(url)` / `image(url, { bitmap })`; when the asset
  build made a KTX2 variant (`src/core/asset-variants.json`), the Basis
  transcoder (`public/basis/`, three's own build) is imported and fetched on
  first use and transcodes to what the renderer reports (`useRenderer`, called
  by `createGameRenderer` for WebGPU and WebGL 2 alike);
- **audio**: `audio(url, context)` decodes per AudioContext from one shared
  download; `media(url)` picks the Opus variant for streamed `<audio>` music
  where `canPlayType('audio/webm; codecs="opus"')` is `probably`, else the MP3;
- **warm-up**: `prewarm` first awaits `assets.settled('high')`, so a model
  that a scene requested while it was being built (a rider mould, the night
  lantern, the practice ghost) is drawn and compiled during the warm-up.

Riders (`src/jumper.js`): only the player's own mould (or the four workshop
moulds when they wear an outfit) blocks start-up. Any other mould downloads
when `setType` first asks for it and swaps in when it arrives (the current
one stays meanwhile); the night lantern loads the first time the head band is
shown; `classicMould()` returns null until the classic mould is in (Krasj
rivals appear a moment later; the practice ghost builds when it lands).

### Asset build (`npm run assets`)

`tools/build-assets.mjs` post-processes what the Blender scripts, texture
packers and music exports write to `public/`. Its outputs are committed like
every other baked asset; `npm run assets -- --check` fails if anything is
still uncompressed, and `test/assets.test.mjs` checks every GLB.

| Class                                           | Settings                                                                                                                                                                                            |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Riders, lantern, gondola, Krasj, Fjordrush kits | EXT_meshopt_compression; `reorder` (vertex cache + fetch); normals 10 bit, colours 12 bit (KHR_mesh_quantization); **positions lossless float32** (CPU code reads them; tests hold sub-micron fits) |
| Hytta decorative kits                           | as above, plus position mantissas rounded to 16 bits with a shared exponent per vertex, like meshopt's exponential filter (gltfpack `-vpf`): float32, no node transform                             |
| Music above 160 kbps                            | Opus 96 kbps VBR in WebM next to the MP3 (fallback). `--verify`: same decoded length, alignment checked every 5 s by cross-correlation                                                              |
| Textures (`*_diff`, `vista`)                    | KTX2 ETC1S (`toktx --encode etc1s --qlevel 255`), sRGB                                                                                                                                              |
| Textures (`*_nor_gl`, `*_rough`)                | KTX2 UASTC level 2 + Zstandard 19, linear (`--normal_mode` for normals)                                                                                                                             |

A GLB that already uses EXT_meshopt_compression is skipped, so re-running
never compounds loss: re-export from Blender, then run it again. The KTX2 step
needs KTX-Software's `toktx` on `PATH`; it was not available in the cloud
container (no package, GitHub blocked), so no KTX2 files are committed yet
and the textures stay WebP/PNG. Running `npm run assets -- textures` on a
machine with KTX-Software writes the `.ktx2` files and the variants list, and
the game picks them up with no code change. Check them with
`tools/model-compare.mjs`-style crops before committing.

Visual check: `tools/model-compare.mjs` renders each model before and after
(lit and as normals) from the same camera; the differences are below one
8-bit step on average (`model-compare.json` in the uplift folder).

### Warm-up (`prewarm`)

A WebGPU/WebGL pipeline is keyed by material, geometry layout, render target
format and MSAA samples, MRT outputs, light set and shadow state.
`renderer.compileAsync` only builds what is visible and in front of the
camera at start, for the current target, and skips shadow maps. So the first
crash, spray burst, lamp, avalanche or replay close-up used to compile in the
middle of a run.

`prewarm(renderer, { scenes, draws })` instead runs the mode's own draw
function in a list of representative states behind the loading label. While
it runs, every `renderer.render` of the registered scene (main pass, sky
capture, SSR/mirror passes, shadow maps) temporarily shows hidden objects and
turns off frustum culling for objects on the camera's layers, so hidden and
off-screen effects get pipelines with exactly the keys play will use. Lights
are left alone (the light set is part of every material's key). State is
restored after each render, and the mode draws its real start frame
afterwards. Mark an object `userData.prewarm = false` to keep it out.

Each mode supplies its states by simulating, not by playing:

- main game (`src/effect-warmup.js`): a hands-off run from the gate (and one
  into the trees when that run stays clean): carve, first flight, crash
  ragdoll at two camera times or finish runout, replay macro, back to the gate.
  Drawing tick 0 last resets tracks, spray, rock snow and the ragdoll exactly
  like a replay seek, so nothing leaks into play.
- Krasj: both routes, drawn at every landmark (fragments, splinters, glass).
- Hytta: the benchmark line and the straight line (fire, chimney, nordlys,
  fireworks).
- Vannsklie: approach, splash (with the wake history), skim, shore, result,
  each twice so both SSR picture paths compile.
- Triksparken: before, at and after every kicker, finish.
- Skistua: every model in the rig.

`?prewarm=0` skips it, for A/B checks. It costs load time: on a real GPU the
draws take milliseconds; on SwiftShader 10 to 60 s.

### Shadow policy (`shadowPolicy`)

Three re-renders each shadow map every frame and again for every extra camera
(mirror, SSR capture, split screen) while `shadow.autoUpdate` is on.
`renderer.shadowMap.autoUpdate` is not read by r187 at all (`Renderer.shadowMap`
is `{ enabled, transmitted, type }`; `ShadowNode.updateBefore` reads only
`light.shadow.autoUpdate` / `needsUpdate`), so nothing sets it any more.
`shadowPolicy(scene, { tier })` turns `autoUpdate` off for every
shadow-casting light it finds, including the cascade lights that three's
`CSMShadowNode` (`src/gpu/sun-shadow.js`) owns outside the scene graph, and
sets `needsUpdate` only when:

- the light, its target (the shadow frustum centre) or the shadow camera
  bounds / map size changed (position tolerance: a quarter shadow texel,
  measured against the last rendered map, so drift accumulates); with
  cascades, also when the camera they are fitted to moves by more than a
  quarter of the finest cascade texel or turns;
- any visible caster changed: its world matrix by more than a quarter of the
  finest orthographic texel at its bounding radius (`|Δt| + √3·max|ΔM|·r`,
  again against the last rendered map, so slow motion still accumulates;
  scenes with a spot or point shadow keep exact checks), visibility,
  instance matrices and count, vertex data version, draw range, morph
  weights, skeleton;
- `invalidate()` was called;
- nothing detectable changed for 12 / 6 / 3 frames (ytelse / kvalitet /
  ultra), which keeps casters animated only in a vertex shader moving.

A map is always rendered together with its matrix, so a skipped update reuses
identical work; it cannot misalign. The moving rider updates the map the same
frame. Savings come from static frames (start gate, menus, pause, photo
mode, results, Hytta's settled rooms) and from extra cameras within a frame.
Stats: `window.__LOMMEHOPP_SHADOW__.stats` (`updates`, `skipped`, `ms`).

## Tools

### Compile hitches: `tools/check-compiles.mjs`

```bash
npm run build && node tools/check-compiles.mjs
MODES=race,pond TIER=ultra WEATHER=natt node tools/check-compiles.mjs
GAME_DIST=/tmp/base/dist COMPILE_OUT=/tmp/before.json node tools/check-compiles.mjs
```

Loads each mode with `?debug=1`, waits for its loading state to end, holds the
draw loop and walks every named debug scene (start, carve, air, crash, fall,
finish, water entry, wake shots, Krasj landmarks, Hytta rooms ...). It counts
browser-level shader compiles and program links (WebGL) or shader modules
and pipelines (WebGPU) by wrapping the browser API, so a build without the
in-game counters is measured the same way. `afterReady.programs` is the
number of mid-run compiles. With the in-game counters present, each step also
names what was linked and for which pass. Results:
[`compile-check-before.json`](./compile-check-before.json),
[`compile-check-after.json`](./compile-check-after.json).

### Frame benchmark: `tools/bench-run.mjs` and `?bench=1`

```bash
npm run build && node tools/bench-run.mjs              # all modes, kvalitet
MODES=race,hytta TIERS=ytelse,kvalitet,ultra FRAMES=300 node tools/bench-run.mjs
```

On a Mac with a real GPU (WebGPU):

```bash
npm run build
BENCH_RENDERER=webgpu HEADLESS=0 GPU_STAMP=1 VIEWPORT=1512x982 \
  BENCH_HOST='Apple M5 Pro, Chrome' BENCH_OUT=docs/bench-run-m5pro.json \
  TIERS=ytelse,kvalitet,ultra FRAMES=600 node tools/bench-run.mjs
```

`HEADLESS=0` gives Chrome a real window and GPU process; the tool already
passes `--disable-gpu-vsync --disable-frame-rate-limit` (uncapped rAF) and
`--enable-unsafe-webgpu`. Keep the window in front. `GPU_STAMP=1` adds
`gpuStamp=1` so WebGPU timestamp queries report GPU render time.

On a phone, no tooling: open any mode with `?bench=1` (main game:
`/?bench=1#fortsett`, which skips the welcome screen; add `&grafikk=ultra`
etc. for a tier). The page plays its fixed script and shows the JSON with a
**Kopier JSON** button when done. Phones keep vsync, so `intervalMs` is the
display rate; `cpuMs` is still the script + submit cost.

How a run works (`src/gpu/bench.js`):

- A virtual clock advances game time by exactly 1/60 s per frame through the
  rAF timestamp and `performance.now()`. The same simulated run is drawn on
  every device and at any frame rate, and adaptive resolution stays at the
  tier's full size, so frames are comparable across devices.
- A fixed per-mode script starts once the mode reports ready: main game,
  Vannsklie, Triksparken and Krasj press the drop button (Vannsklie also
  holds up), Hytta runs its own benchmark tape, Fjordrush starts a solo time trial. Then `benchWarmup` frames are skipped and
  `benchFrames` frames measured.

Reading the result (per mode and tier):

| Field                          | Meaning                                                                                                                                                                                            |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cpuMs` p50/p95/p99/max        | Sum of all rAF callbacks in a frame on the real clock: game script, simulation steps and render submission. Not GPU execution.                                                                     |
| `intervalMs`                   | Real time between frames. Uncapped on desktop with the tool's flags; vsync on phones. On SwiftShader this is dominated by software rasterisation.                                                  |
| `gpuMs.mean`                   | GPU render time from timestamp queries (`GPU_STAMP=1`, WebGPU only), else `null`.                                                                                                                  |
| `drawCalls`, `triangles`       | Per frame, counted in `renderer.info.update` for every pass.                                                                                                                                       |
| `compileHitches`               | Measured frames in which at least one pipeline was created. Should be 0.                                                                                                                           |
| `pipelinesCreated`             | Pipelines created during the measured frames.                                                                                                                                                      |
| `allocKBPerFrame`              | JS allocation rate from Chrome's sampling heap profiler, including objects already collected, over warmup + measured frames (tool only).                                                           |
| `topAllocators`                | Allocation sites charged to the nearest game function (Three.js internals are charged to their caller). Use `GAME_URL=http://localhost:5314` with `npx vite --port 5314` for unbundled file names. |
| `heapGrowthMB`                 | `performance.memory` growth over the run (Chrome only, coarse).                                                                                                                                    |
| `shadowMapRendersPer100Frames` | Shadow-map renders (`ShadowNode.updateShadow` calls, one per light or cascade per camera) per 100 measured frames.                                                                                 |
| `heaviest`                     | The 12 objects with the most triangles per measured frame (name, draws, triangles, frustum culling, LOD), for culling and LOD audits.                                                              |

`IDLE=1` adds `benchIdle=1`: the mode reaches ready and is measured without its script (the start
screen), which shows what an idle scene costs and whether its shadow maps stay still.

Results from this container: [`bench-run-before.json`](./bench-run-before.json)
and [`bench-run-after.json`](./bench-run-after.json). "Before" is the base
commit with only the measurement layer (`compile-stats.js`, `bench.js` and
the two hook lines in `renderer.js`) applied.

### Shadow frames: `tools/shadow-frames.mjs`

Screenshots consecutive bench frames (`?bench=1&benchStep=1` lets the tool
release one frame at a time) of a moving rider, so two builds render the
same simulated frames. Used to check that the shadow policy never leaves the
rider's shadow behind.

### Page load: `tools/asset-load.mjs`

```bash
npm run build
NETWORK=fast4g node tools/asset-load.mjs                    # every page, cold cache
PAGES=race,hytta NETWORK=none LOAD_OUT=/tmp/load.json node tools/asset-load.mjs
```

Opens each entry page with a cold cache through the Chrome DevTools Protocol and records every
response (bytes on the wire, type, priority, start and end time). `NETWORK=fast4g` throttles to
Chrome DevTools' Fast 4G profile (165 ms latency, 9 Mbps down, 1.5 Mbps up). It reports bytes and
requests per type up to `window.__GAME__.ready` and for `AFTER_MS` (default 5000) after it, the
time to ready and `networkMs` (last byte before ready). Pages open with `?prewarm=0`, so SwiftShader
shader compiles do not dominate the time; `START=1` presses the start key after ready. `GAME_DIST` serves another build, so before and after can be compared.

### Model compare: `tools/model-compare.mjs`

Renders every model of `MODEL_CLASSES` from the same camera with two builds of `public/`
(`BEFORE_DIR`, for example a `git worktree` of the base commit) and writes before, after and a
side-by-side with 4x zoomed crops, plus per-pixel difference statistics (mean, p99, pixels over 8/255)
for lit colour and for normals. Use it after changing compression settings.

## Results from this container (software rendering)

All numbers below come from headless Chrome with **SwiftShader (software WebGL)** in a cloud
container. They show relative change and correctness (compiles, allocations, draw counts), not what
a real GPU does. Before = `main` plus the measurement layer only; after = this branch.

### Shader compiles after the loading state (`tools/check-compiles.mjs`)

kvalitet tier, 640x360. Each mode walks every named debug scene after ready. Counts are WebGL
program links. Files: `docs/compile-check-before.json`, `docs/compile-check-after.json`.

| Mode  | Before | After |
| ----- | -----: | ----: |
| race  |      2 |     0 |
| jump  |      1 |     0 |
| fri   |      1 |     0 |
| pond  |      8 |     0 |
| park  |      2 |     0 |
| krasj |     14 |     0 |
| hytta |      6 |     0 |
| total |     34 |     0 |

The cost moves into loading: links before ready grew a little (race 55 -> 61, hytta 80 -> 89), and
SwiftShader load time grows by seconds to a minute in hytta and pond. On a real GPU the program
links take milliseconds; `?prewarm=0` turns the warm-up off for comparison.

### Frame cost (`tools/bench-run.mjs`)

60 frames after 10 warm-up frames, 640x360, kvalitet. CPU ms is the sum of rAF callbacks per frame
(p50/p95/p99/max). Files: `docs/bench-run-before.json`, `docs/bench-run-after.json`.

| Mode  | CPU before          | CPU after           | Hitches | Alloc KB/frame | Draws | Triangles |
| ----- | ------------------- | ------------------- | ------- | -------------- | ----: | --------: |
| race  | 7.9/10.8/13.1/13.1  | 9.5/18.7/28.1/28.1  | 0 -> 0  | 1305 -> 288    |   140 |    330685 |
| jump  | 8/16.5/50.5/50.5    | 6/13.2/17.1/17.1    | 1 -> 0  | 654 -> 300     |    81 |    363181 |
| fri   | 5.1/8.8/13/13       | 5.1/11.1/16.2/16.2  | 0 -> 0  | 376 -> 286     |   106 |    247985 |
| pond  | 9.6/17.4/25.3/25.3  | 8.2/19.2/22.6/22.6  | 1 -> 0  | 1195 -> 228    |   131 |    689886 |
| park  | 6.6/9.4/11.9/11.9   | 5.5/11.9/16/16      | 0 -> 0  | 1410 -> 192    |    71 |    295674 |
| krasj | 6.3/10.5/38.4/38.4  | 7.2/12.7/20/20      | 1 -> 0  | 678 -> 288     |   111 |    330174 |
| hytta | 13.2/28.3/36.3/36.3 | 12.6/28.2/38.3/38.3 | 0 -> 0  | 693 -> 491     |   133 |    657065 |
| rush  | 7.1/13.2/32.3/32.3  | 6.7/12.2/15.6/15.6  | 0 -> 0  | 978 -> 288     |    86 |    258881 |

Draw calls and triangles match before and after (within a few dozen triangles from streamed
parts), so the scripted runs render the same scenes. Single CPU runs on a shared container are
noisy. An interleaved A/B with 120 frames (before, before, after, after) gave:

| Run      | race p50/p95, KB/frame | hytta p50/p95, KB/frame |
| -------- | ---------------------- | ----------------------- |
| before-1 | 6.5/9.2, 1178          | 6.9/12.1, 478           |
| before-2 | 7.0/10.6, 1199         | 6.8/11.5, 491           |
| after-1  | 5.4/8.6, 225           | 8.1/15.4, 361           |
| after-2  | 5.6/8.3, 222           | 7.5/12.5, 367           |

Race is faster and allocates about 5x less. Hytta allocates less, but its CPU time is not clearly
better. The shadow policy costs 0.04-0.07 ms per check, so that is not the reason; it is unexplained.

Most of the remaining allocation sits inside the renderer (the view-Z MRT pass and node updates),
not in game code. `topAllocators` in the JSON lists the sources.

### Shadow maps (earlier uplift)

The first version of the policy (before the sub-texel tolerance, cascades and instance checksums
below) still re-rendered every frame on the start screens of race, hytta and krasj. Its race frames
90-92 were pixel-identical to the base and 330-332 differed in 54-101 scattered pixels. See "Shadow
maps per 100 frames" for the current numbers.

### Frame cost, this branch (`tools/bench-run.mjs`)

100 frames after 20 warm-up frames, 640x360, kvalitet. Before = the base commit with this branch's
`bench.js` only. Files: `docs/bench-run-assets-{before,after}.json`, idle runs `docs/bench-idle-{before,after}.json`.

| Mode  | CPU p50/p95 before | CPU p50/p95 after | Alloc KB/frame | Draws | Triangles |
| ----- | ------------------ | ----------------- | -------------- | ----: | --------: |
| race  | 11.2/25.2          | 8.6/15.6          | 294 -> 282     |   200 |    403848 |
| jump  | 9.1/19.5           | 8.0/14.8          | 321 -> 326     |   108 |    411745 |
| fri   | 6.8/17             | 7.2/12.3          | 257 -> 260     |   153 |    290119 |
| pond  | 9.3/21.6           | 8.1/13.4          | 205 -> 202     |   132 |    698526 |
| park  | 5.5/13             | 5.6/10.2          | 168 -> 167     |    71 |    296634 |
| krasj | 5.5/10.9           | 5.8/15.8          | 220 -> 239     |   120 |    338818 |
| hytta | 14.5/29            | 22.7/62.5         | 418 -> 419     |   133 |    656493 |
| rush  | 6.3/16.8           | 6.8/15.5          | 230 -> 228     |    85 |    251019 |

Draws and triangles are identical, so the runs render the same scenes. CPU times on this shared
container are bimodal: an interleaved Hytta A/B (base, after, base, after) gave p50 22.4, 13.9, 15.9,
22.5 ms, so the Hytta row is noise, not a regression. The per-frame fixes in this branch (crash lens
focus, start-hold pose) remove a few allocations per frame; most of the remaining allocation is in
the renderer (`view-z-mrt.js`), the flock, the post quad and the physics step (`sluff.js`). Hytta's
large number is a one-time burst in the crash (`scatter` in `src/krasj/hytta/physics.js`, about
13 MB whether 70 or 310 frames are measured) while V8 warms up and deoptimises, not a steady cost.

### Page load (`tools/asset-load.mjs`)

Cold cache, Fast 4G, `?prewarm=0`, local server without HTTP compression (scripts are sent
uncompressed here; a CDN gzips them). Before = base commit, after = this branch. Files:
`docs/asset-load-before.json`, `docs/asset-load-after.json`.

| Page  | Ready ms before | Ready ms after | MB to ready before | MB to ready after | Models MB before -> after |
| ----- | --------------: | -------------: | -----------------: | ----------------: | ------------------------- |
| race  |           14421 |           9182 |               6.92 |              3.66 | 4.02 -> 0.72              |
| jump  |           13159 |           9391 |               7.04 |              3.93 | 3.81 -> 0.66              |
| fri   |           12829 |           8146 |               6.92 |              3.66 | 4.02 -> 0.72              |
| pond  |            9881 |          12366 |               6.07 |              3.33 | 3.81 -> 1.04              |
| park  |           10609 |           6589 |               5.78 |              2.67 | 3.81 -> 0.66              |
| krasj |           13189 |           8345 |               7.33 |              3.70 | 4.62 -> 0.94              |
| hytta |           40570 |          24266 |              28.97 |             13.39 | 23.02 -> 7.40             |
| rush  |           17436 |          15673 |               6.35 |              4.58 | 3.60 -> 1.79              |

Download time (`networkMs`) fell on every page (pond 7543 -> 5808 ms); pond's ready time after is
dominated by SwiftShader shader compiles, not by the network. The wins come from loading only the
chosen rider (the other four riders and the lantern load on demand) and from meshopt compression.
Scripts grew by about 40 KB (meshopt decoder and the asset manager). Music is not in these numbers:
it streams through `<audio>` when played and now picks the Opus variant where supported.

### Shadow maps per 100 frames

Scripted runs (`tools/bench-run.mjs`, kvalitet, 640x360) are unchanged, as they should be: the
rider moves every frame (race/jump/fri 200 = two maps per frame, the other modes 100). Idle start
screens (`IDLE=1`):

| Mode  | Before | After | Draws before -> after |
| ----- | -----: | ----: | --------------------- |
| race  |    200 |    34 | 203 -> 93             |
| jump  |    200 |    34 | 106 -> 59             |
| fri   |    200 |    34 | 154 -> 64             |
| park  |     34 |     6 | 0 -> 0                |
| krasj |     37 |     6 | 0 -> 0                |
| hytta |     98 |    17 | 132 -> 119            |
| pond  |     33 |    33 | 0 -> 0                |
| rush  |     33 |    33 | 0 -> 0                |

Causes found with `stats.causeObject`: the low branches in race are rebuilt every frame with the same
matrices, which bumped `instanceMatrix.version` (now compared by content), and sub-texel idle motion
(now within the quarter-texel tolerance). The remaining 34 per 100 are the idle refresh of
shader-animated casters on the kvalitet cadence plus cascades.

Correctness: `tools/shadow-frames.mjs`, race frames 90-92 and 330-332 at ultra, 960x540, base vs
this branch. In a crop around the moving rider and its shadow, 1-3 pixels per frame differ by more than
8/255 (mean 0.05/255); whole-frame differences are scattered speckles from the quantized model
normals. No shadow lag. Images: `shadow-frames-before-after.jpg` in the review folder.

### Draw calls and triangles (LOD and culling audit)

Scripted runs, kvalitet: 71-200 draws and 0.25-0.70 million triangles per frame (pond peaks at 1.16
million in frames that also render the water capture). `heaviest` in the bench JSON lists the
largest objects: the horizon meshes (`summitAtmosphereMesh0-2`, 22 k triangles each, and
`coastAtmosphereMesh`, 54-72 k) drawn once per frame, terrain tiles, and Hytta's batches, which
already do per-instance frustum culling, sub-pixel culling and a near/far LOD on the CPU (that is why
their meshes have `frustumCulled = false`). These budgets are far below what current desktop and
phone GPUs draw at 60 fps, so no LOD or culling change was made; the measurement is kept so a
regression shows up.
