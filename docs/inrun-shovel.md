# A continuous blade beside the Hoppbakke inrun

Use gate 10 on Hagehoppet and let the skier run straight. Watch the left edge of the red shovel as it passes the camera. A bright line of snow came through the plastic, then flickered across it as the angle changed.

## Geometry

A [ribbed plastic snow shovel](https://plastika.hr/en/proizvod/lopate-za-snijeg/) has a continuous scoop, raised reinforcement, a metal cutting edge and a wooden shaft. The reference establishes construction. Dimensions come from the [stadium model](../src/stadium.js), with [80 mm per world unit](../src/physics.js).

The old fifteen boxes overlapped across the width but stepped forward by up to 0.63 × (1 − 36/49) = 0.167 units. That exceeded the 0.145-unit thickness. At the outer seams an oblique ray could pass between them. The two fasteners also stood in front of the face without a mounting plate.

Bend one closed sheet, the rim, ribs, cutting strip and socket plate on the same parabola. Retain the 275 mm span, 50 mm dish depth, 0.095 radian tilt, five ribs and original handle. The sheet thickness of 6.9 mm, rounded shoulders, rib taper and mounting plate are modelling choices. Across 24 intervals the maximum chord error of the quadratic is 0.63/24² units, about 0.09 mm. All pieces remain in the existing shadow-casting stadium mesh. Only the geometry changes. Light, exposure, camera and gameplay remain untouched.

## Measurements

- Run `node --test test/stadium.test.mjs` to probe both outer folds. For a denser sweep aim along (side × k, 0, −1) for k = 0.7, 1 and 1.4. Use the same middle point as the test, sweeping across it from −0.020 to 0.020 in steps of 0.001 on each side. Of 246 rays, 42 passed through the old blade, zero through the new.
- Open `/?hopp=1&debug=1&vaer=sol&grafikk=kvalitet&renderer=webgpu` at 1024 × 600, DPR 1. Base 7654193, Chrome on Apple M5 Pro, random seed 34. In the capture harness hold lens meter gain at 1, lock drawing size and settle traced lighting. At tick 260, s = 14.167, the camera sees the gap between the two outermost strips. In [20,105) × [335,530) count green samples at least 56 levels brighter than both neighbours three pixels away, requiring each neighbour to have red above 95 and exceed green by 70 and blue by 65. This isolates the bright seam against red plastic. The count fell from 173 to zero.
- Following the [Afterlight boundary check](https://developers.openai.com/blog/building-afterlight-with-astra), shift only camera X by ±0.000625 units (±50 µm), then repeat in reverse with time and blur frozen. The old count moved between 177 and 174, the new count stayed zero. Repeated positions matched exactly. Enable blur, advance three ticks per view from 140 to 293 and play at 34 fps. The same tick 260 measured 173 → 0 in motion.
- The entire image changed by more than eight levels in at least one RGB channel at 20,777 pixels in daylight and 7,670 in a 960 × 540 WebGL night view at 260. Both views matched exactly at 320 after the blade passed. In a narrow 390 × 844 WebGL low view, only the earlier pass is visible (211 changed pixels at 145 and zero at 260). This is primarily a landscape improvement.

## Cost

After warmup at tick 260, alternate seven-frame blocks A B B A A B B A and take the median renderer GPU lap. Numbers include other visible geometry and passes.

| View | Draws | Triangles | GPU ms |
| --- | ---: | ---: | ---: |
| WebGPU quality, day | 83 → 83 | 602,175 → 602,739 | 5.67 → 5.25 |
| WebGL low, portrait | 48 → 48 | 286,175 → 286,739 | 4.49 → 4.52 |
| WebGL quality, night | 88 → 88 | 325,907 → 326,471 | 10.59 → 13.38 |

The stadium gains 564 triangles and 74,448 bytes of vertex attributes. No new texture, pass or frame update. The night sample varied widely. Switching just the merged geometry in one scene, six seven-frame blocks per version gave 12.71 → 13.50 ms.

A final night control shortened the block to one measured frame after each warmup draw, alternating A B B A fourteen times in the same scene. Median GPU times reversed to 14.27 → 12.23 ms. The median of the 28 paired differences was +0.15 ms. CPU submission stayed at 1.30 ms. These short shared-machine samples cannot establish a speedup or exclude a small cost. No sustained run or physical phone test.
