# Environment benchmark results

Chrome 159 headless on Apple M5 Pro, CSS and drawing buffer 1280 × 720, DPR 1. Solar preset requested throughout. Hytta uses its own blue-hour sky. Baseline and candidate use the same measurement hooks. The runner alternates build order and discards 30 warm-up frames per run. Each table reports medians of run-level measurements. See [configuration and implementation](environment-detail.md).

A paced run uses the browser’s 60 Hz animation clock. FPS uses 1,000 divided by each run’s mean interval, rounded to one decimal. These are browser callbacks with game draws, without external measurement of display scanout. The 16.7–16.8 ms variation is below one refresh. Uncapped tests measure scheduling plus frame work and are listed separately. CPU p95 is time in animation frame callbacks. GPU timestamp queries were off.

## Reading the results

The eight standard windows on two backends matched 60 FPS at the median with zero in-window compile hitches. The standard comparison preceded the final Hytta instance upload change. For the final high-tier runs, Ultra WebGPU matched 60 FPS and Metal reached 60 FPS against 58.5 in the same batch. Occasional stalls remained. The worst Ultra WebGPU intervals were 66.7 ms on main and 50.1 ms on the candidate. Both Metal builds peaked at 33.4 ms. The uncapped Metal p99 rose from 38.8 to 47.7 ms even though its median run average improved. The repeated WebGL result led to the explicit POM switch.

These are short desktop windows. No phone, high-DPI, split-screen, extended thermal or full weather matrix was certified. The reported rates do not establish parity at higher refresh rates. Smaller CPU and geometry costs in one mode are not credited to another.

## Kvalitet at 60 Hz

Build order is base → opt.

| Window | Runs × frames per build | FPS | p50 ms | p95 ms | p99 ms | Slowest 1% ms | CPU p95 ms | Draws | Triangles |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| race-webgpu | 5 × 120 | 60 → 60 | 16.7 → 16.7 | 16.7 → 16.7 | 16.8 → 16.8 | 16.8 → 16.8 | 4.1 → 4.1 | 170 → 170 | 819009 → 726609 |
| race-webgl | 5 × 120 | 60 → 60 | 16.7 → 16.7 | 16.7 → 16.7 | 16.8 → 16.8 | 16.8 → 16.8 | 3.9 → 3.9 | 170 → 170 | 819009 → 726609 |
| jump-webgpu | 5 × 120 | 60 → 60 | 16.7 → 16.7 | 16.8 → 16.8 | 16.8 → 16.8 | 16.8 → 16.8 | 2.1 → 2.1 | 153 → 153 | 861685 → 769249 |
| jump-webgl | 5 × 120 | 60 → 60 | 16.7 → 16.7 | 16.7 → 16.7 | 16.8 → 16.8 | 16.8 → 16.8 | 4.2 → 3.8 | 153 → 153 | 861685 → 769249 |
| fri-webgpu | 5 × 120 | 60 → 60 | 16.7 → 16.7 | 16.7 → 16.8 | 16.8 → 16.8 | 16.8 → 16.8 | 3.9 → 3.2 | 85 → 85 | 549879 → 549879 |
| fri-webgl | 5 × 120 | 60 → 60 | 16.7 → 16.7 | 16.7 → 16.7 | 16.8 → 16.8 | 16.8 → 16.8 | 3.6 → 3.4 | 85 → 85 | 549879 → 549879 |
| pond-webgpu | 5 × 120 | 60 → 60 | 16.7 → 16.7 | 16.7 → 16.7 | 16.8 → 16.8 | 16.8 → 16.8 | 3.3 → 3 | 194 → 194 | 4192557 → 3731097 |
| pond-webgl | 5 × 120 | 60 → 60 | 16.7 → 16.7 | 16.7 → 16.7 | 16.8 → 16.8 | 16.8 → 16.8 | 3.1 → 3 | 194 → 194 | 4192557 → 3731097 |
| park-webgpu | 5 × 120 | 60 → 60 | 16.7 → 16.7 | 16.7 → 16.7 | 16.8 → 16.8 | 16.8 → 16.8 | 1.8 → 1.8 | 90 → 90 | 601708 → 509308 |
| park-webgl | 5 × 120 | 60 → 60 | 16.7 → 16.7 | 16.7 → 16.7 | 16.8 → 16.8 | 16.8 → 16.8 | 1.8 → 1.8 | 90 → 90 | 601708 → 509308 |
| krasj-webgpu | 5 × 120 | 60 → 60 | 16.7 → 16.7 | 16.7 → 16.7 | 16.8 → 16.8 | 16.8 → 16.8 | 2.2 → 2.1 | 163 → 163 | 696848 → 604448 |
| krasj-webgl | 5 × 120 | 60 → 60 | 16.7 → 16.7 | 16.8 → 16.8 | 16.8 → 16.8 | 16.8 → 16.8 | 1.9 → 1.8 | 163 → 163 | 696848 → 604448 |
| hytta-webgpu | 5 × 120 | 60 → 60 | 16.7 → 16.7 | 16.7 → 16.7 | 16.8 → 16.8 | 16.8 → 16.8 | 1.8 → 1.9 | 122 → 122 | 779583 → 779583 |
| hytta-webgl | 5 × 120 | 60 → 60 | 16.7 → 16.7 | 16.7 → 16.7 | 16.8 → 16.8 | 16.8 → 16.8 | 3.6 → 3.4 | 122 → 122 | 779583 → 779583 |
| rush-webgpu | 5 × 120 | 60 → 60 | 16.7 → 16.7 | 16.8 → 16.7 | 16.8 → 16.8 | 16.8 → 16.8 | 3.6 → 3.5 | 174 → 174 | 846192 → 846432 |
| rush-webgl | 5 × 120 | 60 → 60 | 16.7 → 16.7 | 16.7 → 16.7 | 16.8 → 16.8 | 16.8 → 16.8 | 3.1 → 3 | 174 → 174 | 846192 → 846432 |

## Shipping Ultra WebGL default at 60 Hz

Build order is base → dist.

| Window | Runs × frames per build | FPS | p50 ms | p95 ms | p99 ms | Slowest 1% ms | CPU p95 ms | Draws | Triangles |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| hytta-webgl | 5 × 120 | 60 → 60 | 16.7 → 16.7 | 16.7 → 16.7 | 16.8 → 16.8 | 16.8 → 16.8 | 3.5 → 2.8 | 133 → 133 | 901148 → 901148 |

## Ultra and Metal with POM at 60 Hz

Build order is base → slots.

| Window | Runs × frames per build | FPS | p50 ms | p95 ms | p99 ms | Slowest 1% ms | CPU p95 ms | Draws | Triangles |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| hytta-webgpu | 5 × 120 | 60 → 60 | 16.7 → 16.7 | 16.8 → 16.8 | 16.8 → 16.8 | 16.8 → 16.8 | 5.7 → 6.2 | 133 → 133 | 901148 → 901148 |
| hytta-webgl | 5 × 120 | 60 → 60 | 16.7 → 16.7 | 16.8 → 16.8 | 16.8 → 16.8 | 16.8 → 16.8 | 6.1 → 3.7 | 133 → 133 | 901148 → 901148 |
| metal-webgpu | 5 × 120 | 58.5 → 60 | 16.7 → 16.7 | 16.8 → 16.7 | 33.3 → 16.8 | 33.3 → 16.8 | 7.7 → 5.9 | 144 → 144 | 2444095 → 2444095 |

## Ultra WebGL repeat, uncapped

Build order is base → flat → slots.

| Window | Runs × frames per build | Mean ms | p50 ms | p95 ms | p99 ms | Slowest 1% ms | CPU p95 ms | Draws | Triangles |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| hytta-webgl | 5 × 150 | 5.62 → 5.66 → 5.85 | 5.5 → 5.4 → 5.5 | 8.3 → 8.4 → 9 | 9.2 → 10.6 → 9.8 | 9.3 → 10.9 → 10.15 | 7.4 → 6.7 → 7.7 | 129 → 129 → 129 | 901148 → 901148 → 901148 |

## Instance index upload comparison, uncapped

Build order is base → opt → slots.

| Window | Runs × frames per build | Mean ms | p50 ms | p95 ms | p99 ms | Slowest 1% ms | CPU p95 ms | Draws | Triangles |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| hytta-webgpu | 5 × 120 | 8.43 → 8.33 → 8.11 | 7 → 7.2 → 7.7 | 14.5 → 15.9 → 13.2 | 32.4 → 27 → 30.4 | 36.7 → 30.4 → 41.3 | 14.1 → 14.3 → 12.5 | 133 → 133 → 133 | 901148 → 901148 → 901148 |
| hytta-webgl | 5 × 120 | 7.08 → 7.67 → 7.45 | 7 → 7.2 → 7.2 | 12.3 → 13.9 → 12.9 | 19.5 → 27 → 15.3 | 21.6 → 29.4 → 19.95 | 11.3 → 13.3 → 11.6 | 133 → 133 → 133 | 901148 → 901148 → 901148 |
| metal-webgpu | 5 × 120 | 14.61 → 13.79 → 13.53 | 12.3 → 12.1 → 11.3 | 33.5 → 32 → 32.8 | 38.8 → 36.2 → 47.7 | 40.6 → 45.45 → 51.9 | 25.7 → 26.4 → 24.8 | 144 → 144 → 144 | 2444095 → 2444095 → 2444095 |

## Ultra and Metal at 60 Hz

Build order is base → flat → opt.

| Window | Runs × frames per build | FPS | p50 ms | p95 ms | p99 ms | Slowest 1% ms | CPU p95 ms | Draws | Triangles |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| hytta-webgpu | 5 × 120 | 60 → 60 → 60 | 16.7 → 16.7 → 16.7 | 16.7 → 16.7 → 16.7 | 16.8 → 16.8 → 16.8 | 16.8 → 16.8 → 16.8 | 3.4 → 3.5 → 3.3 | 133 → 133 → 133 | 901148 → 901148 → 901148 |
| hytta-webgl | 5 × 120 | 60 → 60 → 60 | 16.7 → 16.7 → 16.7 | 16.7 → 16.7 → 16.7 | 16.8 → 16.8 → 16.8 | 16.8 → 16.8 → 16.8 | 2.1 → 2 → 2.1 | 133 → 133 → 133 | 901148 → 901148 → 901148 |
| metal-webgpu | 5 × 120 | 60 → 60 → 60 | 16.7 → 16.7 → 16.7 | 16.8 → 16.7 → 16.7 | 16.8 → 16.8 → 16.8 | 16.8 → 16.8 → 16.8 | 2.6 → 2.4 → 3 | 144 → 144 → 144 | 2444095 → 2444095 → 2444095 |

## Ultra and Metal uncapped

Build order is base → flat → opt.

| Window | Runs × frames per build | Mean ms | p50 ms | p95 ms | p99 ms | Slowest 1% ms | CPU p95 ms | Draws | Triangles |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| hytta-webgpu | 5 × 120 | 6.51 → 7.36 → 6.89 | 5.9 → 6.3 → 6.3 | 12.8 → 13.2 → 13.5 | 17.7 → 24.4 → 18.4 | 20.15 → 26.8 → 21.8 | 12.3 → 13.1 → 11.5 | 133 → 133 → 133 | 901148 → 901148 → 901148 |
| hytta-webgl | 5 × 120 | 6.5 → 7.06 → 6.64 | 6.5 → 6.5 → 6.3 | 9.1 → 10.5 → 10.4 | 12 → 27.3 → 23.1 | 12.2 → 29.35 → 28 | 8.5 → 9.9 → 8.7 | 133 → 133 → 133 | 901148 → 901148 → 901148 |
| metal-webgpu | 5 × 120 | 12.87 → 12.64 → 11.36 | 10.2 → 10.7 → 9.3 | 30.4 → 30.2 → 30.7 | 34.7 → 45.6 → 33.7 | 39.75 → 47.8 → 35.4 | 23.7 → 21.5 → 22.4 | 144 → 144 → 144 | 2444095 → 2444095 → 2444095 |

## Stage definitions

Each stage was measured against the preceding snapshot. Stages used real active-play windows. The following exploratory runs used uncapped Chrome. Background load changed between groups, so compare within rows only. The course names match the runner.

* **base** is main at 9a6189f with instrumentation. **p0** includes ridge and crowd index changes plus the initial lighting worker. **p0b** uses the optimized Rust kernel. Short unpaced windows could restart terrain work before worker submission. The final overlap cache and job policy addressed this, with worker completions verified in the paced runs.
* **p1** adds placement, decals, wear and weather. **p2** adds receiver-aware contacts, foliage and cloth shading and flag CPU savings.
* **p3** adds snow and tree silhouettes and ice transmission. The initial Metal probe upload emitted shader errors. Those results are excluded. **p3b** uses the corrected prefiltered cubes with POM disabled.
* **p4b** adds the first 7–14 step POM shader. **opt** includes the revised 5–10 step shader on desktop Ultra and Metal, the new overlap cache, and reduced instance updates. **flat** uses opt with POM disabled, except in the Ultra WebGL repeat where it uses slots with POM disabled. The flat Metal variant retains the two local probes. **slots** is opt with explicit versioned uploads for the Hytta part index list, capture-settle handling and small construction-time fixes. **dist** uses the same approach with WebGL POM opt-in. Stage 2 pools three pairs with two additional reverse-order pairs after re-opening the same snapshots. Kvalitet uses neither POM nor local probes.

## Stage 0 · geometry and lighting

Build order is base → p0.

| Window | Runs × frames per build | Mean ms | p50 ms | p95 ms | p99 ms | Slowest 1% ms | CPU p95 ms | Draws | Triangles |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| race-webgpu | 5 × 150 | 7.14 → 6.75 | 6.8 → 6.6 | 8.2 → 7.9 | 13.1 → 13.3 | 13.25 → 13.5 | 6.8 → 6.5 | 170 → 170 | 818515 → 726115 |
| race-webgl | 5 × 150 | 4.47 → 4.56 | 4.4 → 4.3 | 5.1 → 5.1 | 9.4 → 9.5 | 9.85 → 10.25 | 4.3 → 4.4 | 170 → 170 | 818515 → 726115 |
| jump-webgpu | 5 × 150 | 4.86 → 4.74 | 4.8 → 4.7 | 5.4 → 5.8 | 6.4 → 6.9 | 6.55 → 7.1 | 3.8 → 3.9 | 154 → 154 | 863581 → 771181 |
| jump-webgl | 5 × 150 | 5.07 → 5.13 | 4.5 → 4.2 | 10.6 → 11.2 | 12 → 20.3 | 12.6 → 25.6 | 9.5 → 9.2 | 154 → 154 | 863581 → 771181 |
| fri-webgpu | 5 × 150 | 5.19 → 5.09 | 5 → 5.1 | 6.5 → 6 | 9.8 → 10.5 | 10.3 → 10.5 | 5.1 → 4.8 | 85 → 85 | 551551 → 551551 |
| fri-webgl | 5 × 150 | 4 → 4.01 | 3.9 → 4.1 | 7 → 6.9 | 8.5 → 9.7 | 9.3 → 9.8 | 5.9 → 6.4 | 85 → 85 | 551551 → 551551 |
| pond-webgpu | 5 × 150 | 4.38 → 4.44 | 4.2 → 4.2 | 5.4 → 5.2 | 5.8 → 5.9 | 6.3 → 5.95 | 4.1 → 4.3 | 191 → 191 | 4188689 → 3667759 |
| pond-webgl | 5 × 150 | 5.19 → 5.28 | 5.1 → 5.3 | 7 → 7 | 7.8 → 8 | 7.85 → 8.1 | 6.1 → 6.2 | 191 → 191 | 4188689 → 3667759 |

## Stage 0 · preliminary Ultra lighting windows

Build order is base → p0b.

| Window | Runs × frames per build | Mean ms | p50 ms | p95 ms | p99 ms | Slowest 1% ms | CPU p95 ms | Draws | Triangles |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| race-webgpu | 5 × 340 | 5.09 → 5.26 | 5 → 5.2 | 6.3 → 6.1 | 11.2 → 10.7 | 11.67 → 11.3 | 5.3 → 5.2 | 181 → 181 | 879913 → 787513 |
| fri-webgpu | 5 × 340 | 5.09 → 5.43 | 4.9 → 5.4 | 6.6 → 6.8 | 10.4 → 11.2 | 11 → 11.25 | 5.3 → 5.5 | 98 → 98 | 591585 → 591585 |

## Stage 1 · placement and finish

Build order is p0b → p1.

| Window | Runs × frames per build | Mean ms | p50 ms | p95 ms | p99 ms | Slowest 1% ms | CPU p95 ms | Draws | Triangles |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| race-webgpu | 5 × 150 | 5.87 → 6 | 5.7 → 5.9 | 7.2 → 7 | 12.5 → 12 | 12.7 → 13.05 | 6 → 5.9 | 170 → 170 | 726115 → 726115 |
| race-webgl | 5 × 150 | 4.63 → 4.68 | 4.5 → 4.6 | 5.4 → 5.5 | 10.1 → 10.2 | 10.25 → 11 | 4.5 → 4.6 | 170 → 170 | 726115 → 726115 |
| fri-webgpu | 5 × 150 | 4.52 → 4.76 | 4.6 → 5 | 6.1 → 6.4 | 9.7 → 10.7 | 10.1 → 10.75 | 5 → 4.9 | 85 → 85 | 551551 → 551551 |
| fri-webgl | 5 × 150 | 4.09 → 4.24 | 4.2 → 4.1 | 6.5 → 7.1 | 9.6 → 10.2 | 10.5 → 10.4 | 5.1 → 6 | 85 → 85 | 551551 → 551551 |
| krasj-webgpu | 5 × 150 | 3.12 → 3.25 | 3 → 3.1 | 4 → 4 | 4.3 → 4.2 | 4.65 → 4.25 | 3.3 → 3.3 | 164 → 164 | 604788 → 604788 |
| krasj-webgl | 5 × 150 | 2.55 → 2.51 | 2.4 → 2.4 | 3.6 → 3.5 | 4 → 4.1 | 4.1 → 4.75 | 3.1 → 3.1 | 164 → 164 | 604788 → 604788 |
| hytta-webgpu | 5 × 150 | 6.94 → 6.94 | 6.1 → 6.3 | 14 → 14 | 29.1 → 29 | 29.45 → 30.55 | 12.7 → 14 | 119 → 119 | 776543 → 776543 |
| hytta-webgl | 5 × 150 | 4.89 → 4.95 | 4.7 → 4.8 | 8.1 → 7.6 | 8.7 → 17.1 | 9.15 → 18.5 | 7.2 → 6.9 | 119 → 119 | 776543 → 776543 |
| rush-webgpu | 5 × 150 | 4.87 → 4.77 | 4.6 → 4.5 | 6.4 → 6.2 | 7.7 → 7.4 | 8.2 → 7.6 | 5.2 → 5.1 | 174 → 174 | 848564 → 848804 |
| rush-webgl | 5 × 150 | 3.72 → 3.87 | 3 → 3 | 7.5 → 7.4 | 20.1 → 20.6 | 22.3 → 26.35 | 6.8 → 6.8 | 174 → 174 | 848564 → 848804 |

## Stage 2 · contacts and transmission

Build order is p1 → p2.

| Window | Runs × frames per build | Mean ms | p50 ms | p95 ms | p99 ms | Slowest 1% ms | CPU p95 ms | Draws | Triangles |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| race-webgpu | 5 × 150 | 4.3 → 4.19 | 4.2 → 4.1 | 4.9 → 4.8 | 9.6 → 10.2 | 10.1 → 10.85 | 4.1 → 4 | 170 → 170 | 726115 → 726115 |
| race-webgl | 5 × 150 | 4.51 → 4.66 | 4.4 → 4.5 | 6.3 → 7.2 | 11.9 → 11 | 13.55 → 14.3 | 5.6 → 5.9 | 170 → 170 | 726115 → 726115 |
| pond-webgpu | 5 × 150 | 4.38 → 4.68 | 3.9 → 4.1 | 7.1 → 8.4 | 8.4 → 10.8 | 8.85 → 12.4 | 6.3 → 7.4 | 191 → 191 | 3667759 → 3667759 |
| pond-webgl | 5 × 150 | 8.58 → 8.97 | 8.4 → 8.6 | 14 → 15.5 | 17.3 → 26.7 | 24.45 → 28.3 | 13.4 → 14.8 | 191 → 191 | 3667759 → 3667759 |
| park-webgpu | 5 × 150 | 2.08 → 3.84 | 2 → 2.3 | 2.7 → 7.9 | 3.9 → 12.3 | 11.2 → 13.8 | 2 → 7.2 | 91 → 91 | 509550 → 509550 |
| park-webgl | 5 × 150 | 4.55 → 4.93 | 3.2 → 3.3 | 12.5 → 13.4 | 14.9 → 19.2 | 15.55 → 21.55 | 12 → 12.5 | 91 → 91 | 509550 → 509550 |
| krasj-webgpu | 5 × 150 | 2.85 → 3.01 | 2.6 → 2.5 | 4.1 → 5.1 | 5.3 → 8.9 | 6.3 → 9.8 | 3 → 3.8 | 164 → 164 | 604788 → 604788 |
| krasj-webgl | 5 × 150 | 4.81 → 4.78 | 3.6 → 3.7 | 10.4 → 10.2 | 14.1 → 14.8 | 14.85 → 14.95 | 9.2 → 9.4 | 164 → 164 | 604788 → 604788 |
| hytta-webgpu | 5 × 150 | 6.49 → 6.89 | 6.2 → 5.5 | 12.1 → 13.3 | 17.2 → 24.5 | 20.9 → 34.15 | 11.5 → 12.4 | 119 → 119 | 776543 → 776543 |
| hytta-webgl | 5 × 150 | 7.6 → 8.08 | 7.4 → 7.1 | 13.7 → 19.6 | 18.4 → 25.6 | 20.7 → 27.2 | 12.8 → 19.4 | 119 → 119 | 776543 → 776543 |

## Stage 3 · silhouette and ice

Build order is p2 → p3.

| Window | Runs × frames per build | Mean ms | p50 ms | p95 ms | p99 ms | Slowest 1% ms | CPU p95 ms | Draws | Triangles |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| race-webgpu | 5 × 150 | 4.42 → 4.38 | 4.4 → 4.3 | 5.2 → 5.1 | 10.1 → 9.2 | 10.65 → 9.6 | 4.2 → 4 | 170 → 170 | 726115 → 726115 |
| race-webgl | 5 × 150 | 4.84 → 4.7 | 4.8 → 4.6 | 5.7 → 5.3 | 10.9 → 10.1 | 11 → 10.55 | 4.8 → 4.5 | 170 → 170 | 726115 → 726115 |
| rush-webgpu | 5 × 150 | 6.77 → 7.32 | 5.7 → 6.6 | 13.3 → 14.9 | 17.3 → 21.5 | 20.45 → 21.95 | 12.4 → 14.1 | 174 → 174 | 848804 → 848804 |
| rush-webgl | 5 × 150 | 4.08 → 4.18 | 3.1 → 3.2 | 8 → 8.3 | 21.2 → 21.2 | 31.55 → 31.15 | 7.4 → 7.6 | 174 → 174 | 848804 → 848804 |

## Stages 3 and 4 · corrected Metal probes and initial POM

Build order is p2 → p3b → p4b.

| Window | Runs × frames per build | Mean ms | p50 ms | p95 ms | p99 ms | Slowest 1% ms | CPU p95 ms | Draws | Triangles |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| metal-webgpu | 5 × 150 | 9.48 → 9.78 → 9.94 | 8.2 → 8.7 → 8.4 | 24.9 → 28.3 → 26.9 | 33.1 → 32.3 → 34.6 | 41.25 → 35.3 → 41.55 | 21.5 → 18 → 19.6 | 145 → 145 → 145 | 3356057 → 3356057 → 3356057 |

## Stage 4 · initial Ultra POM

Build order is p3b → p4b.

| Window | Runs × frames per build | Mean ms | p50 ms | p95 ms | p99 ms | Slowest 1% ms | CPU p95 ms | Draws | Triangles |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| hytta-webgpu | 5 × 150 | 6.49 → 7.02 | 5.9 → 6.4 | 13.7 → 17.2 | 24.7 → 30.3 | 25.65 → 31.7 | 13.4 → 16.6 | 129 → 129 | 901148 → 901148 |
| hytta-webgl | 5 × 150 | 4.55 → 5.02 | 4.6 → 4.6 | 6.6 → 8.9 | 7.7 → 15.6 | 7.9 → 16.5 | 5.8 → 7.4 | 129 → 129 | 901148 → 901148 |
