# Keeping the Christmas settings on the table

In ordinary Hytta, hold right for nine ticks starting at tick 300, then release. The first tabletop strike happens at tick 491. At tick 495 a plate, cutlery, napkin, satsuma and glass still occupy their original places, but the wood underneath had already flown away. [The simulation](../src/krasj/hytta/physics.js) deliberately propagates the shock along the table, so individual settings receive their own hits later.

## Support during breakup

Each [banquet bay](../src/krasj/hytta/layout.js) measures 2.28 × 3.2 m. The runner spans about 0.84 m after fitting [the model](../public/hytta/feast.glb). The skier's deck is [200 mm long](../src/krasj/hytta/scale.js). With the camera this close, a missing board exposes the chair and floor behind a setting.

For direct strikes at or above the tabletop, the [prop renderer](../src/krasj/hytta/props.js) keeps a side board under the settings whose rotated footprints overlap it until the last one takes its recorded hit. The contacts stay in place with them. The first trestle still follows the scored projectile immediately. The other trestle, balusters and stretchers support the loaded boards. As a board pulls free it blends into the usual camera cutaway over 40 ms of simulation time. This duration and the quarter-second safety limit are visual choices. The red runner, centre dishes and bare boards retain their previous timing. No body, hit, input or replay data changes.

## Verification

The [regression](../test/hytta-table.test.mjs) checks a reverse seek around release at ±1/16000 tick, a missing setting, a low hit, a secondary and an unloaded piece. A separate sweep held right or left for 0–24 ticks in increments of three, starting at 180, 240, 300, 345, 390 or 420, with neutral, up or down held. Across the 306 tapes, 293 direct top strikes released all settings in 23–27 ticks. None needed the 30-tick fallback. All 64 low or side strikes and 521 secondary strikes retained their previous ages.

At tick 495 the camera and score matched. In the paired 864 × 486 image, 125,385 pixels (29.9%) differed by at least 40 in an 8-bit RGB channel. This measures the visible extent of the change. For motion, start at tick 488 and step by four times the [current rate](../src/krasj/hytta/direction.js) at 30 frames/s with the live pose interpolation. Hold TV playback fixed in both captures.

## Cost

Desktop Chrome, six warmups, 36 paired frames in alternating order. Median draw submission excludes screenshots. Only WebGPU waits through queue completion.

| View | Calls | Triangles | Submission | Through completion | Peak renderer bytes |
| --- | ---: | ---: | ---: | ---: | ---: |
| WebGPU quality 864 × 486 | 124 → 122 | 853,428 → 851,241 | 2.00 → 2.00 ms | 10.30 → 10.15 ms | 183,742,956 both |
| WebGL low 390 × 720 | 61 → 59.5 | 362,986 → 362,994 | 1.15 → 1.20 ms | — | 142,801,747 both |

The settings lists are computed once for six bays. Existing matrix and contact batches carry the change. Visibility and shadow refresh vary between frames. These short runs do not establish sustained frame rates or physical phone performance.
