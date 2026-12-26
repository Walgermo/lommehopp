# Keeping Fjordrush skis on the moving waterline

In the near chase, watch the 7 on the ski as it crosses the last few waves. The water could slice through the graphic, then drop below the tail. Long triangular facets also crossed the surrounding water.

## Cause and fix

The [rider](../src/rush/buoyancy.js) samples the wave function directly. The [sea](../src/rush/water.js) samples it at mesh vertices and interpolates in between. At course distance 1111 the old desktop mesh had **4.84 units between rows**. An entire 1.87-unit wind wave could disappear between samples. The impact packet has an even shorter carrier wavelength of 2π / 4.5 ≈ 1.40 units. See [GPU Gems, §1.3.3](https://developer.nvidia.com/gpugems/gpugems/part-i-natural-effects/chapter-1-effective-water-simulation-physical-models) on mesh sampling.

Move the dense part of the close mesh 21 units farther out and give it more rows by trading some columns. From the short leads at 1055 through distance 1128, across the full racing width, both grid axes now have spacing below π / 4.5. This is an axis spacing bound. Interpolation still smooths short crests, especially across triangle diagonals on coarse pointers. The skier still banks and can dip a ski into the water.

The mesh remains fixed in world space so the sampling pattern stays put as the camera moves. Its outer boundary, the distant mesh, wave spectrum, buoyancy, spray, mirror pass and race logic are unchanged. Each close mesh costs the same number of triangles. Desktop goes from 476 × 176 to 374 × 224 cells, coarse pointers from 340 × 128 to 272 × 160.

## Replay and controls

Following the [Afterlight movement comparison](https://developers.openai.com/blog/building-afterlight-with-astra), start at the gate on seed 123456 with one racer at start 0 and packed recovery. Each 60 Hz tick, steer by 0.28 × (course line 16 units ahead − x) − 0.26 × lateral velocity, clamped to ±1. Leave jump and tilt neutral. Use the near camera, WebGPU Kvalitet, 960 × 540, DPR 1 and fixed resolution. Seed visual randomness with the 32-bit LCG from the [sky comparison](rush-sky.md). Draw ticks 0, 1520, 1550, 1580, 1600, then 1619–1666.

On those 48 consecutive frames the camera and race positions matched. At tick 1630 the ski crop (x 435–525, y 400–502 inclusive) had 197 → 543 red pixels, counting red above 100, 1.6 times green and 1.3 times blue. The more meaningful measure is agreement with the waves. At each tick, sample nine points around the rider at lateral offsets 0 and ±0.17 and course offsets 0 and ±0.85. Compare waveHeight with the linear interpolation of that same function over the containing triangle. These are geometric errors in scene units, independent of exposure.

| Grid | RMS error | Peak error | Samples over 0.01 of 432 |
| --- | ---: | ---: | ---: |
| Desktop | 0.02242 → 0.00165 | 0.06391 → 0.00436 | 238 → 0 |
| Coarse | 0.03369 → 0.00310 | 0.07642 → 0.00795 | 336 → 0 |

Run `node --test test/rush-waves.test.mjs` for spacing, triangle budgets and centreline checks. On the same time sweep at earlier distances 1055–1092, peak centreline error rose slightly from 0.00260 to 0.00264 on desktop and 0.00455 to 0.00507 on coarse pointers. Far beyond the finish area the mesh still stretches toward the horizon.

A separate WebGL Ytelse pass used a 412 × 820 touch viewport and the same route. At tick 1630 the tail crop (x 137–275, y 607–762 inclusive) went from 43 to 447 red pixels under the same colour test.

## Cost

Compare fc0d173 and the new mesh on WebGPU. Warm both versions through tick 1619, then time ticks 1620–1659 in paired ten-frame blocks, alternating the order and reversing it in a second run. Use the game GPU timer and synchronise the queue after each frame.

| Mean over 80 frames per variant | Before | After |
| --- | ---: | ---: |
| Draws | 87.45 | 87.45 |
| Triangles | 690,467 | 690,467 |
| Renderer textures | 58 | 58 |
| Renderer bytes | 97,102,014 | 97,101,366 |
| GPU span, ms | 4.22 | 4.87 |
| CPU submission, ms | 2.15 | 2.20 |
| Synchronised wall time, ms | 16.42 | 16.19 |

The higher GPU cost reproduced in both orders. More small triangles now cover visible choppy water. The short desktop test cannot establish sustained frame rates or phone performance.
