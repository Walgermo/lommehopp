# Keeping the skier in view over the fjord

The [course profile](../src/rush/course.js) drops from the pier at height 4 to below the water over the next scene unit. The ice surface is at 0.19. One unit is 80 mm on the model, so the pier stands 305 mm above the ice.

The [long lens](../src/long-lens.js) samples eight points from the skier to the camera. The old height query stopped at the end of the pier, extending its top across the entire fjord. With the skier on the ice the focus is at 0.19 + 0.72 = 0.91. At the first probe, one eighth of the way to the eye, clearing the fictitious pier required an eye height of 0.91 + 8 × (4 + 1.1 × 0.125 × 0.375 − 0.91) = 26.04 units. This turned the chase into an overhead shot as the skier descended.

The clearance query now follows the actual profile, retaining the ice height as a conservative lower bound over open water. The existing 12-unit easing of the chase camera over the lip is unchanged. No changes to the race, collision surface, lens projection, replay data or underwater shot are needed.

## Reproduce

Run `node --test test/rush-finish.browser.mjs` for the near and wide cameras on ice, on the skim and after the splash. The test checks both eye height and how much of the frame the skier occupies.

For the moving comparison use seed 152, one time-trial racer at start 0, packed recovery and the near camera. Each 60 Hz tick, steer by 0.28 × (course line 16 units ahead − x) − 0.26 × lateral velocity, clamped to ±1. Keep jump and tilt neutral. Warm the view at tick 1609, then draw ticks 1610–1705 sequentially. All 96 recorded rider positions, speeds, air heights and skim states matched on both backends. The first camera difference was tick 1634.

At tick 1670 on WebGPU the eye moved from height 26.04 to 4.02 and the camera's X rotation went from −69° to −18°. At 960 × 540 the central crop (39–61% of width, 34–82% of height) contained 336 → 3,508 red pixels. This measures the visible red suit and ski in this shot, with red above 100/255, 1.65 × green and 1.35 × blue. It is specific to this outfit.

A separate low-tier WebGL check held the rider pose and time fixed. Crossing the end of the pier, the end of its drop and the ice edge at offsets of −1, 0, +1, 0, −1 steps of 1/16000 unit gave identical poses on the return trip and a height range below 0.000003 units at each boundary.

## Cost of the restored view

Alternating the two variants at every tick in Chrome with fixed resolution gave these medians over 96 paired frames. The lower angle brings the existing mountains, ferry and near-water reflection into view. It can therefore draw more of the scene. Renderer-reported peak memory was unchanged.

| Backend | Draws | Triangles | Draw submission | Through queue completion | Peak bytes |
| --- | ---: | ---: | ---: | ---: | ---: |
| WebGPU quality 960 × 540 | 79 → 95.5 | 545,469 → 725,831 | 2.95 → 3.20 ms | 7.55 → 8.40 ms | 97,619,532 |
| WebGL low 390 × 720 | 59 → 60.5 | 374,139 → 379,898 | 2.20 → 2.35 ms | — | 55,139,165 |

WebGPU p90 through completion was 10.45 → 10.90 ms. WebGL submission excludes GPU time. These are short desktop runs, including a portrait viewport. Physical phone performance remains unmeasured.
