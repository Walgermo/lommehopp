# Lommehopp frame pacing

## Hytta Metal impact and GPU queue depth

The comparison starts from `b063ba2`. A Chrome trace showed the renderer thread waiting inside Dawn's command buffer (`WaitForAvailableEntries` / `WaitForGetOffset`). The long JavaScript frames included time blocked on the GPU process. Separate runs recorded a peak of 78 outstanding frame completion callbacks. No pipelines compiled during measured play.

Two changes address different parts of that problem.

* The skier visibility shader wrote fragment depth across the room, including furniture that could never cross the skier. This limited early depth rejection during expensive PBR shading. With the same three-frame queue limit, an isolation run with the override disabled on props took about 5.2 ms per frame versus 9.9 ms with the override everywhere. Disabling it outright would let debris hide the skier. The new code bounds the two projected capsules instead. Heavy batches share the full vertex and index buffers between two instance lists. Only potential obstructions use custom depth. The two materials share the room probe, indirect light, surface textures and shading nodes. Both lists retain the original combined shadow range.
* Only Hytta Metal limits outstanding game frames. At five it waits asynchronously for the oldest queue completion before requesting another frame. There is no timer or FPS target. Other modes retain the original scheduling path. During a wait the benchmark holds its virtual clock so auxiliary animation callbacks cannot count as rendered frames. The real interval includes the entire wait.

### Uncapped impact replay

Headless Chrome 159 on Apple M5 Pro with browser frame limiting and GPU vsync disabled. Both production builds ran the same seeded impact scene with sun, Metal, WebGPU, 1280 × 720 viewport and drawing buffer, DPR 1. Two browser sessions reversed creation order and alternated playback order, with eight runs per build per session. Each run had 30 warmup and 240 measured frames at a fixed 16.67 ms simulation step. FPS uses total measured frames divided by total elapsed time. Percentiles are medians of per-run percentiles. Max includes every trial.

| Build | FPS | Mean ms | p50 ms | p95 ms | p99 ms | CPU p95 ms | Over 16.77 ms | Max ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Before | 122.7 | 8.15 | 7.05 | 15.25 | 27.05 | 14.15 | 136 of 3,840 | 33.1 |
| After | 186.3 | 5.37 | 5.00 | 7.65 | 20.25 | 4.10 | 55 of 3,840 | 30.2 |

All runs ended at tick 567 with 272 breaks, 598 targets and 51,480 points. The game drew every measured frame. Median reported draws went from 153 to 157. Median reported triangles stayed at 3,272,355, with identical shadow update counts and texture allocation. Three's counters exclude indirect chip draws. Both local probes and both parallax relief maps loaded in every run.

Three additional screenshot pairs after 40, 110 and 240 measured frames had mean absolute RGB channel differences of 0.56, 0.64 and 0.88 on a 0–255 scale. Small local differences remain. A separate real-time run with the benchmark disabled verified that the game advanced, held its tick while paused, and resumed.

### Independent completion check

Four extra runs per build sampled the first canvas texture acquisition per frame using a real clock and requested a GPU completion callback there. Timing from the first acquisition through final GPU queue completion, including warmup, covered 270 frames per run. Throughput rose from 113.2 to 179.3 FPS (8.83 to 5.58 ms per frame). Mean work remaining at the end of the replay fell from 370.7 to 16.7 ms. The peak outstanding callback count fell from 78 to 5. Short windows can give the old build an apparent head start because it can submit most of the scene before the GPU finishes it.

These checks measure different boundaries. Canvas acquisition gaps in the instrumented runs still reached 38.0 ms versus 36.6 ms before. The earlier 157.2 ms interval did not recur in either build in the final paired runs. The trace and timings support relief of queue pressure, with no guarantee against isolated browser or GPU stalls.

Reproduce with the two production build directories, then reverse their order and use a second output directory.

```sh
BUILDS=dist-before,dist-after MODES=metal BACKENDS=webgpu VIEWPORT=1280x720 \
  FRAMES=240 RUNS=8 BENCH_OUT=artifacts/metal-a node tools/bench-scenes.mjs
```

## Follow-up on Frikjøring and Hytta

The baseline for this round is the game **after** the earlier work below. Values are paired before → after, uncapped at 1280 × 720, DPR 1, Chrome 159 on the M5 Pro. The runner alternated builds and repeated each comparison with reversed page creation order. The same 30-frame warmup, active scenes, presets, effects, fixed simulation step and aggregation rules apply. These are measured animation-frame intervals, including scheduling and queue waits.

| Scene | Frames per build | FPS | Mean ms | p50 ms | p95 ms | p99 ms | Over 16.77 ms | Max ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Frikjøring WebGPU | 1,800 | 334.1 → 336.6 | 2.99 → 2.97 | 2.70 → 2.70 | 4.10 → 4.25 | 8.05 → 8.55 | 0 → 0 | 10.2 → 10.9 |
| Hytta WebGL 2 | 3,840 | 205.7 → 207.5 | 4.86 → 4.82 | 4.70 → 4.60 | 7.40 → 7.30 | 11.90 → 10.75 | 14 → 24 | 29.7 → 32.2 |
| Hytta Metal | 3,840 | 110.9 → 111.4 | 9.01 → 8.98 | 7.60 → 7.95 | 16.15 → 15.80 | 33.35 → 28.90 | 236 → 223 | 160.1 → 157.2 |

* Frikjøring groups the original coast indices into angular sectors and selects one contiguous range using conservative bounds. The crest view went from 551,551 to 459,995 median triangles, with the same 85 draws. Normals, reflection bake and vertex positions are unchanged.
* Hytta draws the sky after opaque geometry so walls can reject hidden pixels. The probe capture retains its prior order. A second WebGL transform texture layout was tested and discarded after worse tail times. The original WebGL palette remains.
* Metal writes only visible opaque chips to indirect draw buffers. Two workgroup widths process the same pages in one compute submission. Three's render counters omit indirect draws, so the reported drop in Metal triangles cannot quantify the GPU savings. A separate trace caught a 122 ms queue submission around impact on the starting build. The historical 261.8 ms frame did not repeat, but a long stall remains and its complete cause is unresolved.
* All 18,960 timed frames drew at the expected resolution, without reported browser errors or pipeline hitches. Paired end ticks, positions and applicable scores matched. Separate final-frame captures matched exactly for WebGL. Mean absolute RGB differences on a 0–255 scale were 0.00875 in Frikjøring and 0.000027 in Metal. These checks sample one frame per path. Average FPS changes below 1% are small relative to session variation. The tails are mixed.

Local evidence lives in `artifacts/pacing2`. Run `node tools/compare-scenes.mjs artifacts/pacing2/paired`. The Frikjøring comparison used `start` and `candidate` before the later Hytta-only changes, and Hytta used `start` and `grouped`. Each Frikjøring order has six 150-frame runs per build. Each Hytta order has eight 240-frame runs per build. Instrumented experiments and screenshots are separate.

## What changed

The active renderer is Three.js r188 with WebGPU and the WebGL fallback. Rust/Wasm handles numerical light tracing. The comparison starts from the local production build **with the environment upgrades already in place**, before this pacing pass. The older [environment timings](environment-timings.md) have a different baseline.

* Hytta keeps intact furniture transforms at fixed GPU addresses. A second region of the same WebGPU buffer holds only the visible groups of broken parts. An object either reads its original matrices or the newly written group. Rewinding cannot expose a stale transform. The Metal room allocates a 415,488-byte buffer in place of its 208,896-byte transform texture. WebGL keeps the tiled texture.
* Particle batches, fracture inputs and contact patches upload only the live slots. A splinter outside the camera still consumes its original slot, preserving which particles appear at capacity. The GPU keeps the original particle geometry, illumination and motion. The changed rectangle of the furniture lighting texture uploads on a break or rewind. Creation, recovery and WebGL still use Three's full texture update.
* When a ski kicks a pine cone or pebble, only the affected span of positions and normals is marked dirty. Multiple edits and offscreen resets merge until the strip renders.
* Fjellside and the classic jump hill send bounds to the existing Rust/Wasm lighting worker. It uses the game's terrain functions, keeps overlap between windows, and returns the packed light texture. Streamed terrain and practice hills retain sliced sampling on the main thread. A worker failure still switches to the JavaScript path.
* Fjordrush keeps the full 2048 × 1024, two-channel snow bed per camera. Each camera marks changed rows in four bands, separating new tracks from old rows recycled half a strip away. The close-up mesh refreshes when its origin changes. WebGL, new textures and full clears use the original whole-texture path.
* Ski spray in Hopp, Fjellside and Frikjøring records new emissions through the last tumble contact. It uploads the written span of the circular buffer, split in two when it wraps. Windblown powder reuses the live particle upload path.

## Uncapped active play

Apple M5 Pro, headless Chrome 159, 1280 × 720 CSS and drawing buffer, DPR 1. Both sides use the same preset, weather, scene, random seed and 30 warmup frames. Kvalitet unless specified. The Metal row uses Hytta's larger room. Ultra and Metal load both POM maps. Metal also loads both local probes. All rows use WebGPU except the WebGL check.

The runner disables GPU vsync and the browser frame-rate limit. It drives simulation at a fixed 16.67 ms per drawn frame while measuring actual browser animation-frame intervals. These include scheduling and GPU backpressure. They do not measure display scanout, isolated GPU duration or a cold page load.

Each pair alternates execution order, then a second browser session reverses build creation order. All trials are included. FPS uses total frames divided by summed run duration from the recorded mean intervals, rounded at source to 0.01 ms. Mean time uses that same duration. The percentiles are medians of per-run percentiles. Slow frames count all intervals over 16.77 ms, allowing 0.1 ms for timestamp quantization around 60 Hz. Max is the single longest observed interval.

| Before → after | Frames per build | FPS | Mean ms | p50 ms | p95 ms | p99 ms | CPU p95 ms | Over 16.77 ms | Max ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Hytta · Kvalitet | 3840 | 139.6 → 150.5 | 7.16 → 6.64 | 5.70 → 5.75 | 12.30 → 11.45 | 24.90 → 23.20 | 11.10 → 10.50 | 87 → 54 | 314.70 → 69.40 |
| Hytta · Ultra | 3840 | 131.7 → 146.6 | 7.59 → 6.82 | 6.00 → 5.80 | 15.10 → 11.55 | 31.40 → 21.55 | 12.85 → 10.80 | 164 → 81 | 258.60 → 73.20 |
| Hytta · Metal | 3840 | 97.6 → 98.3 | 10.25 → 10.17 | 8.00 → 8.75 | 25.05 → 19.20 | 35.00 → 33.95 | 19.05 → 17.15 | 440 → 359 | 256.60 → 261.80 |
| Fjellside | 1800 | 279.0 → 292.7 | 3.58 → 3.42 | 3.10 → 3.15 | 4.60 → 4.15 | 10.15 → 9.20 | 3.80 → 3.30 | 2 → 2 | 22.10 → 20.20 |
| Hopp | 1800 | 305.1 → 321.1 | 3.28 → 3.11 | 2.90 → 2.90 | 4.45 → 3.90 | 8.75 → 7.40 | 3.05 → 2.60 | 2 → 0 | 17.40 → 15.10 |
| Frikjøring | 1800 | 331.5 → 328.5 | 3.02 → 3.04 | 2.80 → 2.85 | 4.50 → 4.60 | 7.85 → 8.35 | 3.35 → 3.65 | 2 → 0 | 22.60 → 14.70 |
| Vannsklie | 1800 | 237.3 → 237.8 | 4.21 → 4.21 | 3.55 → 3.55 | 7.25 → 7.15 | 8.65 → 8.80 | 6.40 → 6.15 | 2 → 2 | 35.10 → 17.60 |
| Triksparken | 1800 | 442.0 → 458.0 | 2.26 → 2.18 | 1.85 → 1.80 | 3.15 → 2.85 | 5.60 → 4.65 | 2.45 → 2.30 | 4 → 1 | 45.90 → 121.90 |
| Krasj | 1800 | 412.9 → 421.1 | 2.42 → 2.38 | 2.35 → 2.20 | 3.45 → 3.35 | 4.05 → 4.15 | 2.70 → 2.65 | 0 → 0 | 9.30 → 9.50 |
| Fjordrush | 1800 | 251.9 → 263.3 | 3.97 → 3.80 | 3.60 → 3.40 | 4.95 → 5.50 | 7.00 → 6.50 | 4.05 → 4.40 | 0 → 1 | 9.70 → 34.10 |
| Hytta · WebGL | 1920 | 177.7 → 170.9 | 5.63 → 5.85 | 5.35 → 5.55 | 8.40 → 9.00 | 14.20 → 16.00 | 7.80 → 8.55 | 14 → 15 | 33.40 → 31.90 |

Each build contributed 26,040 measured frames. The three Hytta WebGPU presets dropped from 691 to 494 slow frames across 11,520 frames, a 28.5% reduction. Ultra gained 11.3% in pooled FPS. Metal's p95 improved but its median frame slowed, and a 261.8 ms stall remains. With only one game page open, eight more runs per build gave 107.6 → 100.7 FPS, 9.29 → 9.93 ms mean, 32.35 → 31.05 ms p99 and 47.5 → 35.5 ms max. That separate check ran the candidate first and baseline second. It did not isolate a cause for the long stall.

Nine of ten WebGPU rows improved in pooled FPS. Frikjøring fell 0.9% and the WebGL fallback fell 3.8%. Fjordrush's p95 went up despite a better p99. Triksparken had a 121.9 ms outlier. Runs varied by session, so small changes cannot establish universal parity. All paired windows matched initial and final tick or rider position except Triksparken, which differed by up to one tick at the end. No measured window had a missing draw, compile hitch, reported worker failure or browser error.

The first pass put Hopp at 285.9 → 281.2 FPS, Fjellside at 340.1 → 345.5, Frikjøring at 330.8 → 336.2 and Fjordrush at 244.0 → 235.2. After changing the ski spray and snow bed, I repeated both builds for those four scenes. The table uses those new pairs. Baseline speed changed between sessions, so compare within each pair.

## Work by thread

Separate instrumented Hytta impact runs counted bytes passed to WebGPU queue writes. The counts include row padding and exclude setup, shader work, video imports and GPU-internal traffic. These runs were excluded from the FPS comparison.

| Preset | Buffer and texture writes per frame | Texture writes over 240 frames | Mean triangles per frame |
| --- | ---: | ---: | ---: |
| Kvalitet | 258,857 → 89,309 B | 34,979,512 → 637,092 B | 948,521 → 946,249 |
| Ultra | 295,877 → 104,521 B | 34,979,512 → 637,092 B | 1,102,728 → 1,099,266 |
| Metal | 633,917 → 201,693 B | 57,200,312 → 793,112 B | 4,042,952 → 4,036,849 |

Metal's room light map alone went from 6,912,000 to 639,840 bytes, a 10.8× reduction. Much of the former texture traffic moved to storage buffers. Combined writes fell 68%. Higher throughput is limited by the rest of the frame, including millions of triangles, shadows, compute and postprocessing.

Separate 150-frame snow captures measured the following writes. The Fjordrush row uses the first pair with identical final rider position and identical end images. A second pair ended about 0.64 course units apart. Including both pairs gives 3,259,373 → 280,417 B per frame. The spray columns sum writes to the 46,800 and 62,400 byte streams. Hopp spends much of this window airborne, so the reduction is specific to that shot.

| Scene | All writes per frame | Selected writes over 150 frames | Work |
| --- | ---: | ---: | --- |
| Fjordrush | 3,242,602 → 277,531 B | 360,759,296 → 2,129,920 B | All texture writes |
| Hopp | 235,986 → 68,018 B | 25,369,656 → 19,656 B | Spray |
| Fjellside | 194,974 → 143,826 B | 6,778,304 → 291,200 B | Spray |
| Frikjøring | 206,438 → 152,609 B | 7,246,044 → 354,172 B | Spray |

The snow mesh alone went from 450 to 99 buffer uploads in the matched Fjordrush pair. The three alpine scenes ended at matching ticks. Mean absolute RGB differences on the final frames were 0.0033 levels for Hopp, 0.0839 for Fjellside and below 0.00001 for Frikjøring. Hopp and Fjellside had applied one extra light bake on the candidate at capture time.

The lighting comparison used the same worker and Rust/Wasm kernel with 12 rays and stride 4. Each course used eight consecutive windows of 385 × 1153 texels, advancing 32 units. Every output byte and height range matched. The warm figures below use the last seven windows. The benchmark alternates paths, summing synchronous job steps on the main thread. Elapsed time includes scheduling and worker execution. Timers have approximately 0.1 ms granularity. The test uses timer polling instead of the in-game render loop.

| Course | Warm main-thread work per window | Warm elapsed | First window elapsed |
| --- | ---: | ---: | ---: |
| Fjellside | 13.7 → 0.2 ms | 272.0 → 240.8 ms | 776.4 → 381.6 ms |
| Classic jump | 3.4 → 0.1 ms | 242.2 → 235.7 ms | 477.5 → 294.7 ms |

## Coverage and limits

The [feature audit](environment-detail.md) lists the materials and supported surfaces. Static wear, material aging, decals and roughness remain part of asset or mesh preparation. Cloth and ice keep their transmission response. The local probes stay prefiltered. POM settings, shadow sizes, postprocessing, simulation and full-resolution drawing buffers were held fixed. The workload reductions come from reusing data, limiting transfers and skipping off-camera work.

The instrumented before/after screenshots at the end of the impact run matched exactly in all three WebGPU presets. The initial screenshots taken immediately after setting the scene differed by up to 1.12 intensity levels on average across RGB channels. The checks cover sampled frames on one desktop. They cannot establish equivalence at every point in a replay or on other hardware.

## Where the same techniques fit next

| Reuse | Candidate | Test before enabling |
| --- | --- | --- |
| Procedural clutter and extra silhouette geometry | Add snapped twigs to the edges of Fjordrush's timber shelters in the existing chunk batch. Use the chunk seed for placement. | Reject overlaps with the racing line and compare triangles in the mirror and shadow passes. |
| Multi-channel decals, cavity wear and material aging | Bake scuffed gate bases, salt stains on dock timbers and rubbed edges on cabin rails into shared variants. | Compare packed channel values on broken and intact props and check compressed atlas memory. |
| Contact shadows | Project patches onto tagged deck and bridge triangles with receiver-edge clipping. | Check overhangs, airborne riders and moving supports in split view. |
| Thickness and transmission | Reuse cloth thickness on gate flags and vary it along the poles' attachment seams. | Check backlit silhouettes and shader sample counts at the lowest tier. |
| Local probes and POM | Test a prefiltered gallery entrance probe on ice and shallow relief on nearby dock boards. | Check for reflection jumps, swimming UVs and extra fragment time at grazing angles. Keep the existing distant material. |

These are follow-up experiments. The benchmark holds artwork, material coverage and quality fixed.

## Reproduce

Use separate production build folders with identical benchmark hooks. The saved local builds under `artifacts/pacing` are `before`, `final` (Hytta and unaffected scenes), `snow` (Fjordrush) and `spray` (the three alpine scenes). The initial build includes local changes beyond the main commit. For a fresh run build the current checkout to `dist` and keep the original baseline.

```sh
npm run build
export BUILDS=artifacts/pacing/before,dist BACKENDS=webgpu
MODES=hytta,metal FRAMES=240 RUNS=8 BENCH_OUT=artifacts/check-hytta node tools/bench-scenes.mjs
MODES=hytta TIER=ultra FRAMES=240 RUNS=8 BENCH_OUT=artifacts/check-ultra node tools/bench-scenes.mjs
MODES=race,jump,fri,pond,park,krasj,rush FRAMES=150 RUNS=6 BENCH_OUT=artifacts/check-scenes node tools/bench-scenes.mjs
BACKENDS=webgl MODES=hytta FRAMES=240 RUNS=4 BENCH_OUT=artifacts/check-gl node tools/bench-scenes.mjs
# Repeat with BUILDS in reverse order and new BENCH_OUT folders.
# Separate instrumented run for screenshots and queue traffic
MODES=hytta,metal CAPTURE=1 UPLOADS=1 FRAMES=240 RUNS=1 BENCH_OUT=artifacts/check-uploads node tools/bench-scenes.mjs
MODES=jump,race,fri,rush CAPTURE=end UPLOADS=1 FRAMES=150 RUNS=1 BENCH_OUT=artifacts/check-snow node tools/bench-scenes.mjs
node tools/compare-scenes.mjs artifacts/pacing/combined
node tools/bench-light-queue.mjs
```
