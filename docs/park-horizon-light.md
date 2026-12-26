# Mountain lighting in Triksparken

Watch the snow faces behind the Norwegian flag and across the valley on the first jump. The sun lights the skier from screen right. The far peaks used a light from a different direction. Rotating a whole scene with its light and camera should leave the picture unchanged.

## Geometry

Triksparken turns the sky group and key light by 1.66 radians around world Y. It also moves the peaks by `0.33 × s` along world Z relative to the camera. The sky shader already works in world space. The summit shader used a local normal and a local position with a world-space light. This misplaced the light by 95.11° in azimuth. The full 3D error depends on elevation, 77.75° for the park sun and 92.73° for the moon.

Use the inverse model transform to express the current light as a direction and the camera as a point in mountain coordinates. In this rigid frame, `n · (Rᵀ L) = (R n) · L`. The same local light drives the frost highlight and atmospheric scattering. The ray from the transformed eye supplies both view direction and fog distance. See [PBRT on transforming points and directions](https://www.pbr-book.org/4ed/Geometry_and_Transformations/Applying_Transformations) and [phase functions](https://www.pbr-book.org/4ed/Volume_Scattering/Phase_Functions).

The park simulates metre-scale skiing at 120 Hz. Its lens photographs a 1:12.5 miniature, with 0.08 m per scene unit. Mountain radii 1,020, 1,940 and 3,440 are scenery distances in scene units. The yaw, translation and light directions come from the game. Relief, exposure, snow response and fog are artistic approximations. This assumes upright, unscaled ridges. Unrotated camera-centred summit groups have identity rotation and a local eye at zero. The coastal shader is separate.

The existing mesh and local rock texture can be reused. Light, camera and mist stay live. Two vertex varyings carry the local light and eye to the fragments. No added pass, texture, asset or baked lighting.

## Reproduction

Open `/triksparken.html?debug=1&vaer=sol&grafikk=kvalitet&renderer=webgpu` at 960 × 540, DPR 1. Release without steering. The named air frame is tick 414 (`s=52.109`), the finish approach is tick 2319 (`s=348.017`). For exact placement call `__GAME__.setPaused(true)` then `__GAME__.setScene('air')` or `__GAME__.setScene('finish')`. For moonlight use `vaer=natt&grafikk=ytelse&renderer=webgl` at 390 × 844.

Following [Afterlight's isolated lighting tests](https://developers.openai.com/blog/building-afterlight-with-astra), render the summit layers alone at 256 × 128. In `node --test test/sky-fog-whiteout.browser.mjs`, turn camera, light and mountains together, then hold only the light still. Count red changes above 8/255. The second check rejects a constant or blank image.

| Renderer | Joint rotation, before → after | Light held still, before → after |
| --- | ---: | ---: |
| WebGPU | 14,794 → 0 | 0 → 7,328 |
| WebGL | 14,791 → 0 | 0 → 7,332 |

An independent CPU check projects the three grid meshes into the actual air camera. For each vertex inside the frustum, orient the smooth normal upward as in the shader. Compare the sign of the local dot product with the sign computed by turning the normal into world space. Of 29,151 day vertices, 19,288 disagreed before. Of 3,295 night vertices, 2,046 disagreed. Afterward the maximum absolute cosine error is below 0.000001 for both. This check includes hidden vertices and omits procedural normal perturbations. The rendered regression above includes those perturbations.

## Play captures

Chrome on Apple M5 Pro, base `b0b2f31`. Pin resolution, seed browser randomness with 34 and hold the run tick to freeze cloud and particle motion. With camera orientation held fixed, step its world X coordinate by ±0.0000625 units around the air pose in order −, +, +, −. The 10 μm sweep checks continuity and the repeated side checks noise. There is no visibility cutoff in this change. Resume movement and capture ticks 331–483 every eight ticks at 15 fps. Count pixels with any RGB channel changing by more than 8/255. Area measures the extent of relighting. The rotation test establishes correctness.

- Sunny WebGPU quality. Frame 10 of the moving sequence (zero-based, tick 411) relights 85,787 pixels (16.55%). Across all 20 frames the extent ranges from 13.44% to 18.37%. At the finish it is 11.59%.
- Moonlit WebGL low. The moon is above the right ridge at tick 414. The old front-lit slope falls into shade. 36,906 pixels change (11.21%). The two tiny camera crossings each change 50 pixels before and after, with zero on the repeat.
- Daylight continuity at tick 414. The summit rectangle x=[240,960), y=[0,210) changes by at most one level on either crossing in both versions, with an identical repeat. The foreground continued to settle on repeated paused frames in both versions. For that reason the daytime still comes from the moving sequence and the paused continuity result covers only the ridge.

Start each timing block from tick 414. Advance two ticks per draw for three warmup and five measured frames. Alternate old and new pages in order A B B A A B on WebGPU and A B B A on WebGL. These are frame medians from Three's GPU timestamps and resource counters. The short samples on a shared machine have considerable timing noise. They do not establish a speedup or phone performance.

| View | GPU ms before → after | Draws | Triangles | Tracked bytes before → after |
| --- | ---: | ---: | ---: | ---: |
| Day, WebGPU quality | 4.17 → 3.60 | 93 | 563,438 | 68,801,304 → 68,802,122 |
| Night, WebGL low | 1.79 → 1.56 | 48 | 284,719 | 26,228,890 → 26,229,581 |

Draws and triangles matched at every sampled tick. Memory counts cover renderer-tracked resources only. Both backends ran on desktop hardware. Physical phones and sustained frame times remain untested.
