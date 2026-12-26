# The Fjordrush finish ice

Watch the clear ice between the checkered buoys as you leave the wooden pier. The old material added a blue edge and direct sun glints. The far mountains reflected in open water disappeared on the shelf. The shelf now picks up the same distant bank and sky. As you rise over the shelf, the reflected view tilts away from the mountains and the cracks become clearer.

## Light and scale

- [Warren & Brandt (2008)](https://doi.org/10.1029/2007JD009744) give [1.311 at 550 nm](https://raw.githubusercontent.com/polyanskiy/refractiveindex.info-database/master/database/data/main/H2O/nk/Warren-2008.yml) for the real refractive index of ice. Use that existing course value and approximate air as 1. The [unpolarized Fresnel equations](https://www.pbr-book.org/4ed/Reflection_Models/Specular_Reflection_and_Transmission) give about 1.8% reflection straight on and approach 100% at grazing incidence on clear, smooth ice.
- At each visible top surface point, reflect the incident view ray about the broad ice normal. Trade the reflected fraction out of the diffuse layer and replace the old rim tint on clear patches. Keep the original direct highlights. The frost mask, half-strength attenuation at the rim, slope coefficients 0.018 and 0.035, and blur of 0.022 plus up to 0.06 for frost and 0.03 for cracks are artistic estimates. Scratches soften the reflection without steering the ray. This is an opaque approximation with no light transport through the slab.
- Reuse the fjord's precomputed coverage, normals, snow and range, [bank haze](rush-bank-haze.md), current light direction and sky gradient. Only the ray and shading change per view. The gradient omits moving clouds. The shelf already appears in the live water mirror, so sampling that target would create feedback. Nearby boats, buoys and riders have no reflection in this film. The broken face and submerged views keep their prior shading.
- A world unit is 0.08 m at [miniature scale](../src/physics.js). The finish mesh still follows the existing 0.5-unit samples. Lengths for the coast lookup stay in world units. The race steps at 60 Hz.

## Repeatable checks

1. In Chrome with DPR 1, use the Rush view, near chase, one rider and course 123456. Seed visual randomness at 42 with the 32-bit LCG (1664525, 1013904223). Set race time to 42 and tick to 2520. Start at x = 0, s = 1032 and v = 23, at course height. Set vertical velocity to v times the forward height difference over one unit, pitch to the arctangent of that difference. Step with no input and hold the initial quality tier. For the control omit the third argument to createIce in the view.
2. Warm the view once at the initial tick. Capture offsets 0, 20, 35, 42, 50, 56, 60, 68, 76, 84 and 92. After the same initial warm-up the motion comparison draws every third tick from 2 through 95 with normal waves, camera and metering. Check the snow shower with seed 123459.
3. Count full-frame pixels whose mean absolute RGB difference exceeds 8 on a 0–255 scale. At offset 42 the counts were 64,815 of 518,400 on quality WebGPU, 48,766 of 337,840 on low WebGL and 60,627 of 518,400 in the WebGPU snow shower. This measures visibility. To isolate actual bank occlusion, disable only the shelf's chart lookup by passing a zero hasMirror uniform to its reflectFjord call. The count against the new image was 6,203 at offset 35, 4,341 at 42, 22 at 50 and zero at 56 through 92.
4. Following the [Afterlight experiment](https://developers.openai.com/blog/building-afterlight-with-astra), hold the race at offset 42, set meter gain to 1 and move the eye horizontally from −5 to +5 µm and back (±0.0000625 units). Across x = [320, 410), y = [210, 323), the largest mean absolute RGB change in either direction was 2 levels before and 1.33 after. No pixel exceeded 8.
5. Run `node --test test/water-mirror.browser.mjs`. Switching only the synthetic bank coverage at 600 units changed mean red by 36.08 levels in the grazing view on both backends. Raising the eye from 2 to 14 units above the same patch reduced the absolute change to about 1.46. Below the ice it was zero.

## Small timing sample

Warm both pages, including offsets 54–59. Alternate six-frame blocks AB BA AB at paired offsets 60–65, 66–71 and 72–77. Below are means over 18 frames per variant including the scene and mirror cadence. Timings use the renderer GPU timer and a synchronized frame wall clock.

| Chrome | GPU ms before → after | Wall ms before → after | Mean draws | Mean triangles | Textures | Renderer bytes before → after |
| --- | --- | --- | --- | --- | --- | --- |
| WebGPU quality 960×540 | 5.785 → 5.764 | 16.42 → 16.39 | 101 | 744,740 | 57 | 97,583,074 → 97,594,700 |
| WebGL low 412×820 | 3.232 → 2.611 | 16.67 → 16.67 | 72.56 | 437,743 | 32 | 55,721,052 → 55,727,455 |

Draws, triangles and texture counts matched in each pair. The added shader arithmetic and coast reads have a cost even though these short runs show no slowdown. No new asset, bake, target or pass. These desktop samples cannot establish a speedup, sustained FPS or physical phone performance.
