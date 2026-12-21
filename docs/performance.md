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
(mirror, SSR capture, split screen) while `shadow.autoUpdate` is on. Note that
`renderer.shadowMap.autoUpdate`, which some older code toggles, is not read
by r187 at all. `shadowPolicy(scene, { tier })` turns `autoUpdate` off for
every shadow-casting light it finds and sets `needsUpdate` only when:

- the light, its target (the shadow frustum centre) or the shadow camera
  bounds / map size changed (position tolerance: a quarter shadow texel,
  measured against the last rendered map, so drift accumulates);
- any visible caster changed: world matrix, visibility, instance matrices
  and count, vertex data version, draw range, morph weights, skeleton;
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

| Field                    | Meaning                                                                                                                                                                                            |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cpuMs` p50/p95/p99/max  | Sum of all rAF callbacks in a frame on the real clock: game script, simulation steps and render submission. Not GPU execution.                                                                     |
| `intervalMs`             | Real time between frames. Uncapped on desktop with the tool's flags; vsync on phones. On SwiftShader this is dominated by software rasterisation.                                                  |
| `gpuMs.mean`             | GPU render time from timestamp queries (`GPU_STAMP=1`, WebGPU only), else `null`.                                                                                                                  |
| `drawCalls`, `triangles` | Per frame, counted in `renderer.info.update` for every pass.                                                                                                                                       |
| `compileHitches`         | Measured frames in which at least one pipeline was created. Should be 0.                                                                                                                           |
| `pipelinesCreated`       | Pipelines created during the measured frames.                                                                                                                                                      |
| `allocKBPerFrame`        | JS allocation rate from Chrome's sampling heap profiler, including objects already collected, over warmup + measured frames (tool only).                                                           |
| `topAllocators`          | Allocation sites charged to the nearest game function (Three.js internals are charged to their caller). Use `GAME_URL=http://localhost:5314` with `npx vite --port 5314` for unbundled file names. |
| `heapGrowthMB`           | `performance.memory` growth over the run (Chrome only, coarse).                                                                                                                                    |

Results from this container: [`bench-run-before.json`](./bench-run-before.json)
and [`bench-run-after.json`](./bench-run-after.json). "Before" is the base
commit with only the measurement layer (`compile-stats.js`, `bench.js` and
the two hook lines in `renderer.js`) applied.

### Shadow frames: `tools/shadow-frames.mjs`

Screenshots consecutive bench frames (`?bench=1&benchStep=1` lets the tool
release one frame at a time) of a moving rider, so two builds render the
same simulated frames. Used to check that the shadow policy never leaves the
rider's shadow behind.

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

### Shadow maps

The policy re-renders a map only when a visible caster, the light or the shadow camera changed
(see Mechanisms). On the start screens of race, hytta and krasj the maps are still re-rendered
every frame because idle-animated casters move (the rider's idle pose, `headSurface` in hytta,
`krasj-snowman`). The saving shows up on paused, photo and frozen frames, and on extra cameras in
the same frame. `window.__LOMMEHOPP_SHADOW__.stats.cause` names what triggered the last update.

Correctness: `tools/shadow-frames.mjs` captured race frames 90-92 (gondola countdown) and 330-332
(rider skiing about 21 km/h) at ultra, 960x540, before and after. Frames 90-92 are pixel-identical.
In frames 330-332, 54-101 pixels differ (mean difference 0.02/255), scattered at foliage edges and
snow glints; none are in the rider's shadow.

### Start page bytes

The built start page loads 6.87 MB. Music streams through `<audio>` only when played, and Hytta's
assets load only on `hytta.html`. All five rider GLBs plus the lantern load eagerly (about 3.8 MB);
loading only the chosen rider is the obvious next step.
