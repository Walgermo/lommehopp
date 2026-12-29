# Fjellposten · Long route plan

The tiny courier crosses one mountain, carrying the same postcard from the summit to the ferry. Let the player see the next destination and learn a new skill on each stretch. Alternate longer journeys with short familiar events that award postmarks. Preserve the original nine stamps, two routes and village choice.

## Route and pacing

| Order | Active target | Design |
| --- | ---: | --- |
| First post | 13 s | Keep the safe start and choice of pin. |
| Ridge | 150 s | Three daylight sections. Learn to carve through gates, retrieve drifting mail and thread the pass. |
| Fork, then Air mail or Over the rock | 13–20 s | Keep the actual clean exit, timing and landing. |
| Kite | 180 s | Three stretches of flight. Steer a mail kite, catch rising air, handle wind and land in the valley. |
| First village stamp | 11–23 s | Choose any open village event. |
| Rounds | 180–240 s | A free-moving postal sled in a winter town. Navigate a network of lanes, make pickups and stops, choose delivery order, handle slippery crossings and match destinations. |
| Second distinct village stamp | 11–23 s | Leave the third available for later. |
| Forest | 186 s | Three night sections. Read lanterns, duck, jump and carry fragile cargo to the shore. |
| Keep it dry | 12 s | Trim the ski across Solvika. |
| Channel | 210 s | Three stretches by mail boat. Navigate around islands, manage currents and slow down to dock. |
| Catch the ferry | 30–40 s | Existing solo descent with route mark and postcard ending. |

A successful route should clear 900–1500 seconds of live simulation. Use distance, physics and objectives to set the pace. Exclude menus, transitions, pauses, retries, optional replays and demos. Test active deliveries, not just nominal course lengths. No loops for experience or waiting for a timer.

## Play and recovery

Each journey has three saved sections with a visible current objective and a new constraint. A missed section retries locally. Keep touch and keyboard controls, on-demand help and bilingual text. Preserve fixed physics ticks. Show route progress on the map, after a section and on the postcard. Replaying a completed journey is optional. Preserve earlier guest and profile progress, including partial saves and the original delivery snapshot. Keep all runs local.

## Build order and checks

1. Integrate section checkpoints, save migration and route locks, then the map, postcard and shared controls. Build the alpine, air and water, and village simulations and their distinct views independently.
2. Run the actual simulations using ordinary inputs with Guided and demos off. Check for idle clears, missed objectives, recovery, reloads and a reset in another tab.
3. Play both branches and village choices, check all 12 shortest orders, verify a complete delivery in the built game and measure clean active durations. Inspect narrow and desktop views. Keep browser acceleration separate from measured simulation time. Check the build and repository regression suite.

## Measured route

The [route test](../test/campaign-manual.test.mjs) plays each independent scene with Guided and previews off. It responds to visible prompts, records 120 Hz simulation ticks for successful runs and reuses those results when enumerating different orders. The two trails and six village orders give **17:16–17:33** to first delivery. Time in menus, loading, pause, retries and the optional collection is excluded. This measures clean gameplay. People may take longer to learn the controls or find a route.

| Journey | Section 1 | Section 2 | Section 3 | Total |
| --- | ---: | ---: | ---: | ---: |
| Ridge | 51.8 s | 51.9 s | 51.9 s | 2:36 |
| Kite | 61.5 s | 61.5 s | 63.5 s | 3:06 |
| Rounds | 56.1 s | 67.4 s | 61.5 s | 3:05 |
| Forest | 63.9 s | 63.6 s | 64.3 s | 3:12 |
| Channel | 70.0 s | 70.0 s | 72.1 s | 3:32 |

The new sections contribute 15:31 on their own. Each requires input. Missing a section costs at most that section's progress. Village routes have no deadline, so a missed turn can be recovered while playing. The journal stores a best score for each completed section. Replaying an earlier section cannot advance the checkpoint. A saved first postcard retains its original stamps after catch-up.

### Adjustments from testing

- The second kite flight originally called for over 350 press and release events in a minute. Letting the controls stay neutral through small wind corrections brought that down to 80 in the 10 Hz prompt test. Air and water now follow separate paths. The channel changes distance between turns and adds two slow zones before docking.
- Village signs now show the turn three metres before a junction. The scripted sled could overshoot a turn with 700 ms of response delay. It cleared all three routes at that delay after the adjustment.
- The control pad can disappear while a player is holding it. Releasing over the new results panel must not trigger a button there.
- The 15 sections also pass with 250 ms and 400 ms of added input delay. The sled driver already waits 300 ms. These are deterministic input tests. They do not establish a human completion rate.

### Reproduction

Run `node --test test/campaign*.test.mjs` for section controls, idle failures, routes, saves and active times. Run `npm run build -- --mode public` and `node tools/check-campaign.mjs` for a fresh guest using the built game in Chrome. The browser test accelerates animation timestamps and keeps normal simulation steps, uses the English HUD and keyboard events, checks a reload on the ridge and verifies the postcard and lodge patch. Flight, water and sliding coefficients are gameplay choices. The reported times measure the game clock.

### Browser results

Two fresh guest runs completed the public build with Guided off. Keyboard took Powder, the park and the café. Emulated touch took Drop, the cabin and the park. Each delivered the postcard at seven stamps and returned for all nine. Keyboard resumed after a reload on the ridge and reopened the completed collection from the Ski Lodge. Touch deliberately missed the fork once, retried it, then checked that the eight-stamp collection and original delivery remained distinct.

After those runs, a separate visual check caught a stretched sled when the viewport changed shape. The camera now updates its projection on resize. The final build passed a check of the actual route pictures and replay buttons at widths of 320, 390, 790 and 1,000 pixels, plus a portrait sled replay with pause and resume.

## Normal-speed playthrough · 29 December

One fresh guest finished all 15 sections, caught the ferry via Powder, the park and the café, then took Drop and returned to the cabin. The original postcard retained its seven stamps after the collection reached nine. Guided and line previews stayed off. Chrome ran at its normal frame rate. Each attempt used a fixed schedule of keyboard or emulated touch inputs planned from course geometry, movement estimates and screenshots. No script read prompts or live simulation state to choose inputs.

First delivery took **19:26** from the sum of Start-to-result intervals, including a missed jump over the rock and two failed forest attempts. Successful attempts accounted for **17:30**. The optional return took **0:38**. This measure includes rendering and in-game slow motion and excludes menus, reloads and editing. The playthrough spanned tuning changes. Focused replays of revised sections are separate. Neither timing method measures first-time human performance.

- The three ridge runs had a similar steering cadence. Letters now drift over a moving blue pickup line and the rock gaps come in pairs. The last kite flight groups hoops by altitude. Revised sections cleared at 13/13, 14/14 and 12/12.
- The forest finale failed twice at 7/18 and 10/18. A mistimed jump could shift the entire remaining run. Forest misses now cost 6% of speed instead of 17%, with wider exits after jumps in the finale. The retry names the first error. The revised run cleared 18/18. In a separate fixed-input regression, one jump 450 ms early yielded 17/18, up from 7/18 with the original handling.
- The sled distinguishes picking up three parcels from handing them over at the square. The boat shows the actual speed and limit in both slow zones and at the quay. Extra targets after each quota count as bonuses.
- The park and cabin allow taking an earned stamp with the button or Enter. Continuing still allows more points or debris bonuses. Claiming early reduced the park from 19.84 to 6.81 seconds and the cabin from 22.94 to 7.88 seconds in separate replays. The route timings above use the full events.

## Screen-only playthrough · 29 December

A separate fresh Chrome guest delivered via Drop, the cabin and the park. The run returned through Powder and the café for all nine stamps, then reopened the original seven. This used the normal game clock, with Guided and previews off. A computer vision controller and manual inputs reacted to rendered frames. The controller had no route tables, scheduled inputs, prompt reader or game-state access. It tracked visual features such as gate pairs, hoop positions, the town map and the angle gauge. The controller was adjusted during play and on retries. Prior familiarity with the game and computer vision make this an imperfect proxy for a first-time player. The earlier timing table uses a separate test.

The forest cleared at 11/15, 11/16 and 17/18. The first docking attempt overshot the flags. Lining up earlier allowed the retry to finish with 10/14 parcels. The pond produced both a dive and a stall before the new tip gauge was added. The indicator tracks the skier's current angle relative to the best angle for the current speed and turn. Its green band matches the same tolerance as the correction cues. A separate replay at 320 × 568 reached the far bank with two gates.

Other fixes from this run keep the map action visible on short screens, move scenery back from the chase camera, show the required count on a failed ski section and acknowledge a navigation click while the next stop loads.
