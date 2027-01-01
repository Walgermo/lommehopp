# Environment detail and frame pacing

See [uncapped frame pacing](frame-pacing.md) for the follow-up changes and their local before/after comparison.

The original reference is main at `9a6189f` with the same benchmark hooks as the candidate. The benchmark holds the display size, camera, render scale, postprocessing and simulation settings. See [the measured comparisons](environment-timings.md). All URLs below use the existing `realism` query. Comma-separated negative names turn subsystems off for comparisons, for example `?realism=-placement,-wear,-decals`.

## Coverage

| Priority | What changed | Cost and boundary |
| --- | --- | --- |
| 1 | Tree and rock anchors guide static grass and needles in 16-unit strips. The score considers slope, distance from the line, ice and shelter. Endless cells put small rocks in spare slots after obstacle placement. Outer Fjordrush banks get pairs of fallen twigs. | The movable object sequence stays intact. Up to 16 extra stones share a pool. Bank twigs add geometry to the existing batch. `-placement` |
| 2 | A separate offline walnut variant combines gouges and transferred paint with tangent normal XY, roughness and linear luminance. Both intact and detached parts use the same UV0, weights and finish. | One packed sample on applicable props. Print UV1 stays separate. The stamps repeat with the material. `-decals` |
| 3 | Signed dihedral angles distinguish convex lips from concave seams within each part. The analysis welds only for adjacency and ignores ambiguous boundaries. | Construction-time vertex colour and finish changes. Very large, sparsely tessellated panels interpolate the wear across the face. `-wear` |
| 4 | Krasj projects existing contact patches into a local tangent frame including ramp grade and cross slope. Hytta clips the opacity disc to a rotated support and follows a moving fragment until it passes the edge or its support breaks. | One patch per existing slot. This approximates local contact on known receivers. It cannot find arbitrary hidden occluders. `-contacts` |
| 5 | Sun bleaching, recessed wood, chipped red enamel, bright steel hoop edges and burnished cutlery respond to the wear mask. Fjordrush timber gets a moisture gradient. | Static appearance. There is no accumulated time or saved weather state. Use `-weather` for bank timber and `-wear` for the shared part treatment. |
| 6 | Shadowed direct lighting responds to doubled cloth hems and thin fabric. Snow-covered boughs transmit less light. Ice transmission decays with distance from the edge. | Thickness estimates use existing channels. No scene colour copy or transparent refraction pass. `-transmission` |
| 7 | Static glazed kitchen tiles and hearth slate use distinct prefiltered cubemaps in Hytta Metal. The original hall capture supplies diffuse lighting, moving pieces and fallback. | Two offline 64-pixel half-float cubes with six roughness levels, 524,160 payload bytes together. No camera capture during play. `-probes` |
| 8 | Tapered, staggered branch tips and a leeward snow overhang use the existing grids. Distant summit interiors skip alternate rows after normal generation. Spectator sections switch index ranges with projected-size hysteresis. | Preserves the finish sign clearance and nearby crowd. Use `-silhouette`, `-ridges` and `-crowd` independently. |

### Close PBR surfaces

Hytta traces the floorboards and fireplace stone by default on desktop WebGPU Ultra and Metal. On WebGL the same shader is available with `/hytta.html?grafikk=ultra&renderer=webgl&realism=pom`. The WebGL repeat measured 5.85 ms with POM, 5.66 ms without it and 5.62 ms on main. The default leaves it off on that backend. Mobile and portable Extreme keep their compact path. The bake integrates slopes from the matching OpenGL normal scans with a periodic coarse-to-fine Poisson solve. Red holds depth, green retains roughness. The shader projects the view direction into a geometric tangent frame, takes 5–10 depth steps, interpolates the first crossing and offsets the albedo, normal and roughness lookups together. The trace fades with distance, minification and extreme grazing angles. A missing packed map falls back to the original roughness file. `-pom` selects the flat UV path. This is approximate self-occlusion within a material. It does not displace geometry or cast new shadow-map silhouettes.

## JavaScript thread audit

Chrome's 500 µs sampling profiles include scene setup as well as active play. Each scene was recorded separately on WebGPU. Sample counts show where to investigate and are not frame times. The browser owns GPU submission and its internal threads. No application worker was observed in the four reference windows. The asset pipeline can independently use decoder workers.

* **Fjellside** had main-thread terrain height evaluation, chart sampling and horizon rays. Physics, input and replay stay on their deterministic path. A dedicated module worker now owns a private Rust/Wasm instance for sun visibility, sky and bounce. Fjellside and the classic jump hill now build the terrain grid on that same worker. The worker samples the same course functions used for gameplay and reuses overlapping ground rows. Custom terrain and practice hills keep their own closures on the main thread, sampling in slices and transferring the two height buffers. Both paths return one RGBA buffer.
* **Vannsklie** had animated cloth, normal accumulation and 113 writeBuffer samples. Common gust terms now run once per flag or column. Normals retain the existing packed implementation. Distance-based crowd indices also reduce GPU work in reflections.
* **Hytta** had 58 writeTexture, 56 writeBuffer and 46 setPipeline samples among 792 samples. Unchanged instance indices no longer trigger a GPU upload. WebGPU keeps intact furniture transforms resident in a storage buffer, uploads visible broken groups consecutively, and updates the changed rectangle of room lighting. WebGL retains the texture palette. Dynamic particle streams and contact patches upload their live slots.
* **Fjordrush** had 56 writeBuffer samples among 838 samples. Course generation and networked simulation remain unchanged. Graphics use existing batches and GPU shading. Moving those API calls into Wasm would still require a browser boundary.

One bake can be active. A moving window can finish while it still covers the rider. Incompatible cuts cancel the job. Errors, unavailable workers, module failures and timeouts fall back to the incremental reference implementation. Debug captures settle synchronously. Inspect `window.__LOMMEHOPP_TRACED__.worker` or disable the worker with `-wasm`. The new worker counters track completed jobs and failed attempts. Main-thread bake time excludes worker waiting.

### End-to-end kernel test

On the 385 × 1153 chart with 16 rays, the first worker version took roughly 264 ms warm against 250 ms in JavaScript. With exact inverse spacing on power-of-two grids and explicit clamping, seven warm medians were **187 ms round trip and 246 ms for JavaScript**. Cold results were 281 and 245 ms respectively. The worker measurement includes cloning the source buffers for the benchmark, two transfers, Wasm copies, tracing and packing. The shared input chart is built before timing. The benchmark checks every output byte. The speedup is specific to this kernel.

Use Rust/Wasm for new large numeric batches when end-to-end profiling supports it. Keep browser APIs and scheduling in JavaScript. Run the fallback and byte comparisons whenever a kernel or its memory layout changes.

## Reproduction

The Wasm module and offline maps ship in public. Ordinary game builds do not require Rust, libwebp or a running browser. Regenerate only when the sources change.

```sh
# rustc 1.94.0 with the wasm32-unknown-unknown standard library
sh tools/build-wasm.sh
node tools/bench-light.mjs
node tools/bench-light-queue.mjs
# cwebp and dwebp on PATH
node tools/bake-detail.mjs
# Chrome on a WebGPU-capable Mac, using the Metal room layout
node tools/bake-cabin.mjs
npm run check
npm test
node --test test/caldera.browser.mjs
npm run build -- --outDir artifacts/new
```

For an exact reference, build the reference revision with the same `src/gpu/bench.js` and keep its output in `artifacts/reference`. Use a separate output folder for each comparison.

```sh
BUILDS=artifacts/reference,artifacts/new MODES=race,jump,fri,pond,park,krasj,hytta,rush \
  FRAMES=120 PACED=1 CAPTURE=1 BENCH_OUT=artifacts/paced node tools/bench-scenes.mjs
BUILDS=artifacts/reference,artifacts/new,artifacts/new LABELS=base,flat,full \
  QUERY_1=realism=-pom QUERY_2=realism=pom TIER=ultra MODES=hytta,metal FRAMES=120 \
  BENCH_OUT=artifacts/uncapped node tools/bench-scenes.mjs
node tools/compare-scenes.mjs artifacts/paced artifacts/uncapped
```

The runner uses a separate local in-memory server per build, Chrome, deterministic randomness and a fixed daily Fjordrush course. It checks active phase, nonzero draws, tick or rider progress, tier, backend and drawing buffer for each window. `PROFILE=1` enables CPU sampling, `GPU_STAMP=1` requests GPU timestamps and `VIEWPORT=1920x1080` changes both sides together. Use separate runs for instrumentation. Uncapped frame intervals include scheduling and do not predict displayed FPS.
