# The ski crossing the Vannsklie waterline

In Classic, tuck down the slope and hold the tip up from first contact. In the portrait chase the skier's feet sink as the ski stalls. On Kvalitet and Ultra the entire striped tail stayed bright in front of the foam until the crash tick. The same problem hid a smaller dip on banked turns.

## Cause and correction

[Water](../src/pond/water.js) was drawing over the solids without testing depth during the skim. The renderer then drew the whole rider a second time above the water. Only the splash phase compared water depth with the actual ski.

From first contact, let the displaced sheet test against the existing solid depth and skip the duplicate rider draw. A boot above a crest stays visible. Where water is closer, the surface contributes reflection and foam over the submerged ski. [PBRT §9.3](https://www.pbr-book.org/4ed/Reflection_Models/Specular_Reflection_and_Transmission) describes the reflected and transmitted paths. The pond still approximates transmission of the toy with alpha blending, without refracting its silhouette. This is a visibility change. A baked mask could not follow each turn, advancing crest and camera angle.

The approach retains the depthless overlay over the snow bed. Keep depth testing through the rollout so the tail can clear the far bank after the ski centre crosses it. Gates, the pace ski and spray still draw in the foreground pass. The low tier, wave solver, crash timing and scoring are unchanged.

## Controls

Following [Afterlight's camera and threshold test](https://developers.openai.com/blog/building-afterlight-with-astra), isolate the crossing on a flat patch, then repeat the real manoeuvre. Run `node --test test/water-mirror.browser.mjs` and `node --test test/pond-water-reflection.test.mjs`. The latter also rewinds to snow after the splash.

Move a red marker of thickness 0.04 through the rider draw path at course distance 120. The ski entering at 54 has yet to disturb that patch. For centres at +0.12, −0.12 and +0.12 model units, both Chrome WebGPU and WebGL gave these counts in the central 60 × 60 pixels. Red must exceed both green and blue by over 100 levels.

| State | Before | After |
| --- | ---: | ---: |
| Above | 3,600 | 3,600 |
| Submerged | 3,600 | 0 |
| Above again | 3,600 | 3,600 |

## Matched chase

Use Classic, WebGPU Kvalitet, sun, 412 × 820, DPR 1 and fixed resolution. Seed the visual RNG as in the [spray comparison](pond-spray-contact.md). Start at tick zero with `createRun()` and use `stepWithTrail` at 120 Hz, mask 1 on snow and 2 on water. Use tick / 120 for scene and lens time. Draw 0, 340, 364–388 by 12, then 398, 400, 402, 404, 408, 416, 424, 430–518 by two, 542 and 602. The rider enters at tick 403 and stalls at 498.

At tick 490 the binding is 0.166 units below still water, about 13 mm on the 8 cm scale. In the crop x = 145–267, y = 558–688 inclusive, the last bright red row moved from 636 to 581. Count red above 100, 1.6 times green and 1.3 times blue. Across the frame 1,629 pixels changed by over 10 levels in any channel, all inside x = 192–219, y = 553–640. No pixels crossed that threshold in the sampled approach or after the stall.

A WebGL Kvalitet dive at 960 × 540 with mask 1 held changed 384 pixels at tick 498 and zero at the splash at 500. On the successful five-gate demo route at WebGPU Ultra, the count fell from 339 at tick 1276 to zero at 1300 as the tail left the pond. In a WebGPU Ytelse night control, ten of eleven samples had no changes over ten levels. Three pixels crossed that threshold in the remaining frame.

## Cost

Compare c791ac6 against the change on the same portrait setup using `demoMask` from [the demo](../test/pond-demo.mjs) for a successful skim. Warm both variants, then alternate six-frame blocks at ticks 500, 512, 524 and 536, stepping two ticks per frame. Reverse the order each pair and repeat the run starting with the other version. Use the game's GPU timer and synchronise the queue each frame.

| Mean over 48 frames per variant | Before | After |
| --- | ---: | ---: |
| Calls | 201.29 | 185.29 |
| Triangles | 1,246,422 | 1,216,630 |
| Textures | 51 | 51 |
| Renderer bytes | 54,114,810 | 54,114,810 |
| CPU submission, ms | 2.79 | 2.73 |
| GPU span, ms | 5.05 | 5.44 |
| Synchronised wall time, ms | 15.46 | 15.48 |

The GPU mean rose by 0.39 ms. Paired block differences varied from −1.37 to +3.10 ms. These short samples do not establish a speedup. Sustained play and physical phones remain untested.
