# Fjellposten · Mountain Mail

**29 December 2026 · Nine stops and fifteen journey sections implemented locally**

Start from the gold envelope in the mode picker or open `/fjellposten.html`. A first delivery combines seven stamp events with fifteen playable sections. The [expanded route](fjellposten-expansion.md) shows the order, measured times and checkpoints. The campaign runs locally, including the solo ferry trial when multiplayer is disabled. [Review evidence and sources](#review-evidence-and-sources).

Use arrows or WASD to steer and adjust pitch. Space jumps, pushes off or hands over a package where shown. Escape pauses, R returns to the start of the stop and the touch controls show the available actions. Preview a line without earning stamps or turn on Guided and follow the prompt for that stop. At the fork, tap the direction immediately after release in Guided, or hold and release on the two cues in manual play.

The journal saves each section and stamp. A retry starts at the beginning of the current section. Earlier saves keep their earned stamps and get credit for crossings they have already passed. It uses a separate key for each local profile and the guest. With blocked storage the map warns the player and carries a checkpoint in the link. Clearing the journey from the postcard requires confirmation. The Skistua patch links back to the card and has no effect on equipment.

### Verification

- Run `node --test test/campaign*.test.mjs` to check the 268 unlock states, all 12 shortest routes, retries, simulation outcomes and save recovery.
- Run `npm run build -- --mode public` followed by `node tools/check-campaign.mjs` with Chrome installed. This launches an isolated local server. The test plays both branches, verifies the preserved first delivery and opens the completed postcard from Skistua. Screenshots go to `artifacts/fjellposten/`.
- The standard browser smoke test uses keyboard events with Guided off and accelerated frame timestamps. The [manual campaign regression tests](../test/campaign-manual.test.mjs) respond to the Norwegian prompts with ordinary inputs. They also check both trails, all village orders, missed timing and a recovery via the lower shortcut.

### Original stamp events · unguided difficulty pass

A fresh guest completed both trails and all nine stamps in two separate scripted Chrome runs with Guided off. Keyboard took Powder, then the park and café. Emulated touch took Drop, then the cabin and park. Each deliberately missed the fork, retried, delivered at seven stamps and returned for the other trail and third village stop. Keyboard recovered from a fall after earning a route mark. Touch skipped the first shortcut and earned a mark later. Both kept the original delivery.

The following measurements use the 120 Hz campaign clock, the centre start, gate 10 and inputs triggered by visible prompts. They measure available time in the game. Actual display latency, reading time and player skill vary.

| Segment | Finding | Adjustment |
| --- | --- | --- |
| Summit and fork | Both exits worked with matched turn and release delays from 0 to 500 ms in the sampled runs. Holding continuously or going straight still misses. | Keep the opening. |
| Over the rock | A press worked for 22 ticks after the first jump cue. It now works for 60 ticks, about 500 ms. | Slow the approach during the cue. Report a missed bar at the crossing, saving about 4.6 seconds per failed attempt. A successful jump still requires a finish. |
| Air mail | The gate 10 cue left 27 ticks to earn a mark. It now leaves 63 ticks, about 525 ms. | Slow the final approach and distinguish a late push from a missing one. |
| Village | An immediate release at the original café cue could miss. A second straight park landing could make a player think a scored trick was lost. | Delay the café release cue, acknowledge the earned trick and show 1/2 after the first village clear. |
| Pond and ferry | Holding a direction from the start of the ferry trial could send the rider well off line. | Ask for short trim taps on water. At the ferry, signal when to wait, turn, release and rejoin. Keep the lower shortcut available after an upper miss. |
| Collection | The postcard initially reopened the seven-stamp snapshot when the player had eight. | Open the updated collection as soon as it gains a stamp. Preserve the first delivery separately. |

The original stamp events alone measured 105–122 seconds at a fixed 250 ms response. With all five journeys, the same twelve routes now measure **17:16–17:33 of active play** through first delivery. These are scripted runs. A first-time player may take longer.

## The journey

A tiny ski jumper has one postcard to get from the top of Granskaret to the mail ferry in Fjellvik. By the time it arrives, the picture on the front tells the story of how you got there.

The first time you see the fjord, it is a blue sliver on the edge of a folded trail map. The last time, your ski hits the water and a little paper ferry collects the card. Turn it over to see your starting line, the route you chose and the trouble you caused along the way.

**Steer to choose the next stop.** At the first fork, two signs point downhill. The blue Powder flags lead to Rock Hop. The orange Drop flags lead to Hagehoppet. Ski a clean line between one pair of entry and exit markers, and that trail inks itself onto the map. The next start is already selected. No menu asks you the same question twice.

**Record what happened.** A successful rock hop leaves a little orange arc. A standing ski jump prints the actual distance. Hit the café window and the corner looks cracked. Clip the cabin chandelier and a tiny crystal dangles from the margin. At the ferry, the player gets a route-specific keepsake. These illustrations can come from a few reusable layers and recorded results. No video capture is needed.

**Let the player set the pace.** Each stop has one clear task, unlimited retries and a visible destination. Finish a stop, see the stamp, then continue with one press. Put the map one tap away and show it automatically at choices. Save after every success. No lives, countdown across events, daily reset, stat upgrades or account requirement. All existing modes stay available directly.

## The first trip

A direct trip takes **seven stamp events and fifteen journey sections**. The table below covers the stamp events. There are **nine unique stamps** across eight modes. Show the current destination and the next choice on the map. Keep the nine-stamp collection inside the postcard so a successful delivery never looks unfinished.

The pacing follows three beats. Learn to pick a line on the summit, experiment with landings and impacts in the village, then bring steering and route choice back for the run to the water. The ferry waits. There is no penalty for pausing or coming back another day.

| Leg | Stop | What earns the stamp | Optional detail on the postcard |
| --- | --- | --- | --- |
| 1 · The summit | **First post** · Fjellside, Hands off | Choose a starting position and finish. No steering. | Beat the centre line of 6.343 s and print the winning margin. |
| 2 · The fork | **Pick a trail** · Frikjøring | Earn the existing clean exit bonus in either marked lane. End the campaign segment at the exit. | Ink the unlocked branch and label it Powder or Drop. |
| 3A · Powder | **Over the rock** · Fjellside, Rock Hop | Jump the orange bar at 20 m and finish. | Print the height above the bar at crossing. |
| 3B · Drop | **Air mail** · Hoppbakke, Hagehoppet | Push before the lip, earn a positive takeoff mark and land standing. Start on gate 10. | Crossing the red 3 m line earns a red postmark. |
| 4 · Village | **Sign your name** · Triksparken | Land one scoring trick in the three-jump run. | Two different scoring tricks add a second flourish. |
| 4 · Village | **Special delivery** · Krasj | Break the café window in Fjellvik, directly or by a chain reaction. | Stamp the longest chain of that run. |
| 4 · Village | **First class** · Hytta | Launch high and hit the chandelier with the jumper on the standard cabin course. | Print the number of objects broken by flying debris beside the crystal. |
| 5 · Shore | **Keep it dry** · Vannsklie, Solvika | Reach the far bank after passing at least two buoy gates. | Five bullseyes add a row of five blue dots. |
| 6 · Fjord | **Catch the ferry** · Fjordrush solo | Earn one route mark by steering through a shortcut or making a bonus carve, then reach open water in that run. | Add a gold ferry for the existing gold trial result. |

**At the fork**, a clean exit unlocks that trail permanently and selects its stop. The first exit gives the fork stamp. Each additional exit can open a new trail but never gives another fork stamp. Clear Over the rock **or** Air mail to reach the village. Revisit the fork to open the other trail at any time. Once opened, retry a branch directly.

**At the village**, the card needs two different postmarks before it can go down to the shore. Show “1 of 2 · Choose another stop” after the first. Any pair works in any order. Let players leave a hard stop for another without losing progress. The third remains available after departure.

**At the ferry**, a valid finish with a mark delivers the card even after a tumble. Show the ferry taking the card, with skip and reduced-motion options. Offer “Turn over” and “Visit missed stops”. Keep the first delivered card intact. Later runs fill a separate complete edition. All nine stamps earn a mail-carrier patch in Skistua. Keep equipment performance identical.

## How the first trip teaches the player

1. **First release.** Put “Fjellposten” beside the existing picker. Start with the player's jumper in the centre. “Pick a start and release. The ski runs straight.” Show the actual release button or key. The first safe result earns a stamp. Make “On to the fork” primary and beating 6.343 s optional. After a crash offer “Try the centre”.
2. **First steering.** Before release, show both destinations and let players rehearse a short steer and release on a preview of the approach. Label each trail with a symbol, name and colour. On the pinned mountain, left is Drop → Air mail and right is Powder → Over the rock. Derive sides from the course. Cue **when to let go** as well as when to turn. The skier's actual exit chooses the next stop.
3. **First timed action.** Show an approach cue before the tap cue. For Rock Hop, use the centre start and the existing clearance prediction. For Air mail, show the push zone and allow any positive takeoff mark with a standing landing. Reserve the tighter “good” timing window for feedback. Give one reason for failure, such as “You landed, but pushed too early. Wait for the stripe.”
4. **Village breather.** Let players pick two short, playful challenges. Preview the target from the approach and introduce just one relevant action per stop. Show the scoring trick or the object that broke. A later unsuccessful jump cannot erase an earlier scoring trick in that run.
5. **Prepare for the finish.** In Solvika, teach ski trim before asking for precise steering. Show “Gates 0/2” and then “Now reach the snow”. On a dive with two hits, coach the tip angle. On a dry finish with too few hits, point out the missed gate. No need to centre gates to pass.
6. **Finale.** Reuse the fork's route symbols at the two shortcut approaches. Preview the first shortcut and point to the second if the player misses. Show “Route mark 0/1”, immediately acknowledge a credited mark, then switch to “Reach the fjord”. A regular turn may earn style without a mark. At the water without a mark, explain the distinction and offer a clean restart. Finishing time is for optional mastery only.

### Retry and assistance

- Offer **Show line** and **Guided play** before the first run, during pause and after a miss. After repeated misses, surface the relevant option beside Retry. Never turn assistance on silently. Preserve the player's choice across stops and let them switch back.
- Show line previews a successful attempt. Guided play can show steering and release cues, slow playback around a decision or let the player arm a jump early with one press. Apply that press at a valid simulated cue. Keep physics, scores and stamp conditions identical. A player's successful guided run earns the same postcard and patch. A watched demonstration or practice rewind earns nothing. If timing remains a barrier, let the player choose the line and use assisted steering through the marked section. Test the assist with the people it is intended to help.
- Each miss should explain one observed cause and offer **Retry this stop** in one action. Retain the gate or pin, allow adjustment and skip repeat introductions. Make films optional. Never replay the previous stop as a retry cost.
- **End missed fork attempts promptly.** Check for an awarded exit first. Otherwise, end on a crash, a centre crossing at entry, a disqualified lane, or leaving the scoring region without earning the exit. Allow an airborne skier to land past the second flags while still eligible. Leave the normal ten-minute Freeride mode unchanged.
- Keep the current objective, input reminder, route map, assists and “Save and leave” available in pause. Use keyboard and touch equivalents, visible focus, readable labels and distinct shapes. Pair important visual timing and success cues with optional sound. Check muted play, reduced motion, both languages and small screens.

## Build sequence and playtest plan

The first section covers **First post → Pick a trail → either Over the rock or Air mail**. Use these three clears as a short usability test before asking a player to finish the whole route.

Test two things in order. **Can a new player steer to the destination they intended?** Once that works, does the postcard make them curious enough to return for the other route?

| Build order | What to deliver | How to check it |
| --- | --- | --- |
| 1. One stop | Campaign entry, objective, retry, first stamp, local resume. | A guest can crash, retry, finish and reload with exactly one stamp. |
| 2. Both trails | Short Freeride segment, two destinations, postcard and return path. | Complete each branch by keyboard and touch. A centre run or missed exit cannot pick a destination. |
| 3. Village | Three choices with independent scenes, two required. | Any pair opens the shore. Repeating one does not. Reloading on another page keeps the route. |
| 4. Shore and fjord | Pond objective, fixed solo trial, ferry ending and catch-up route. | A splash in the pond fails. A credited finish in the fjord succeeds. An idle finish cannot win. |

### Playtest with new players

**First round.** Observe five new players for usability problems. Include touch and keyboard players and people who use accessibility features. Give them a fresh guest start. Let them play without coaching. At the fork, ask where they intend to go without naming the options or explaining the controls. Record intended and actual exit, attempts, failure cause, use of help, retry time and whether they can describe what to do next. Watch for voluntary replays before asking them to try the other path.

**First-session target.** Aim for at least four of five to reach their intended trail within three tries. Investigate every blocked player, unexplained failure, wrong destination and failed resume. Have everyone leave and return between the fork and its destination. Require zero lost stamps. Treat these as local design decisions. Five sessions can reveal confusion but cannot establish replay rates or retention. Revise the problem stop and repeat with fresh players.

**Full trip.** Once both trails work, test every village pairing, both pond failure cases, a finale with a recovered fall and post-delivery catch-up. Include a return the next day. Measure active riding, retries, loading and time spent reading separately. Compare active time with the 15–25 minute target. If most of the time comes from retries at one stop, improve its teaching before adding content.

## Progress and save rules

| Situation | Required behaviour |
| --- | --- |
| A run ends | Accept only a live attempt for its selected, unlocked stop and matching course version. Save the outcome before starting a film or navigating. A repeated result callback cannot award twice. |
| A route changes | Store the active destination, unlocked exits and unique stamps separately. Never remove a previous unlock. Keep the first delivery snapshot independent of later bests. |
| The player closes the game | Resume at the start of the unfinished stop or the next choice. Never require a completed stop again. Show the current goal and the last stamp. Mid-run physics snapshots are outside this first version. |
| The save cannot persist | Verify the [journal](../src/campaign/journey.js) by reading the saved data back. If only session storage works, say “Saved in this tab”. If neither works, warn **before** starting and carry a minimal local checkpoint between pages, for example through a copyable resume code. Never claim a durable save without a successful readback. |
| A save is old or damaged | Version the schema and course IDs. Migrate recognised stamps, restore the last valid checkpoint on failure and offer a confirmed restart. Test a stale second tab so it cannot erase newer clears. |
| The player changes modes | Normal play, daily challenges, multiplayer, practice and replay cannot award campaign progress. Keep the campaign guest-local and unranked. Scope saves to a local guest or profile without silently merging players on a shared device. |

### Implementation boundaries

- **Guest entry.** Campaign launches need an explicit local path before the [name and ranked-start checks](../src/game/run.js) and equivalent checks on standalone pages. Do not submit scores, overwrite normal records, advance daily goals or compete with the regular next-run prompt. Preserve language, sound, input and motion settings.
- **Course identity.** Use a small manifest with stable stop IDs, bilingual goals and course versions. Pin Freeride v5 mountain `794401`, standard Hytta, Solvika Open and solo Fjordrush `547451` when testing those stops. Keep daily rotation outside the journey. The map connects independent courses.
- **Stamp checks.** Use the [Freeride exit tick and line](../src/freeride.js), [Rock Hop pass and finish](../src/fjell-lines.js), [standing jump with a positive takeoff mark](../src/jump.js), a scoring [park landing](../src/park/physics.js), [café glass hit](../src/krasj/physics.js), current-run [chandelier achievement](../src/krasj/hytta/records.js), [two gate hits and a successful crossing](../src/pond/physics.js), and [a solo full-course finish with at least one carve or shortcut](../src/rush/trial.js). A previous best or lifetime medal cannot substitute for the current attempt.

## Review evidence and sources

**Route model.** The [route tests](../test/campaign.test.mjs) enumerate 268 reachable combinations of stamps, exits and completed sections for a single run. From every one, both delivery and collecting all nine stamps remain possible. The two trails, three village pairs and two possible orders per pair give 12 shortest routes. The model assumes successful attempts and counts unlocks only. It cannot prove usability, navigation, save recovery or the difficulty of a live campaign.

**Pre-implementation simulation checks.** The gameplay rules were compared with `origin/main` revision `9fad8a0`. The checks used the local checkout and ten existing test suites covering the relevant modes. All 84 tests passed. The probes below use synthetic inputs. Counts describe the tested inputs, never expected player success rates.

| Question | Observation | Design decision |
| --- | --- | --- |
| Can newcomers steer from the centre? | On mountain 794401, 40 of 110 left holds and 26 of 110 right holds produced a clean exit. Each direction used 10 start ticks from 0 to 540 in steps of 60 and 11 durations from 60 to 360 in steps of 30. Holding continuously from release missed both clean exits. | Teach release, preview the route and give immediate feedback on a miss. Retest both directions with humans. |
| How short are the cues? | The centre-line Rock Hop predictor lit for 39 ticks, about 184 ms. At gate 10, the existing good-timing band occupied 13 ticks, about 128 ms. These estimates use normal approach rates and exclude device latency. | Provide anticipation and optional guided input. A perfect tap is never required. |
| Does any push count? | At gate 10, no push and a push about 50 cm early both landed at 1.98 m with zero takeoff marks. A push about 10 cm before the lip reached 2.49 m with 5 marks. | Require a positive takeoff mark. |
| Are two gates enough? | A passive Solvika run hit two gates and dived. Adjusting trim without steering hit two and crossed. | Show both requirements and coach the missed one. |
| Is an ordinary turn enough for the ferry? | On the pinned fjord, only 3 of 24 scripted one-second steering holds earned a mark and finished. Holds started every two seconds from 0 to 22 in both directions. | Point out the shortcut signs and show exactly when a mark counts. |

### Additional checks

- **Opening.** In a sweep of 51 whole-centimetre starts from −25 to +25 cm, 19 beat the centre without steering. Starting 8 cm right produced 6.240 s. That makes speed a useful optional discovery. See [Fjellside tests](../test/fjell.test.mjs).
- **Fork.** [Freeride tests](../test/fri-fork.test.mjs) demonstrate both clean exits on the proposed mountain and no bonus through the centre. The campaign needs a new finish at that moment because normal Freeride continues.
- **Finale.** On the proposed seed an idle solo run reached the water in 31.069 s with no marks. [Two recorded routes](../test/rush-sector.test.mjs) finished in 26.213 s and 33.045 s, each with a carve and a shortcut. The second recovered from a fall. This is why a deliberate move matters more than a strict time cut for the first ending.
- **Village and shore.** On the standard cabin course an idle run toppled the tree, so that would make a poor objective. A straight high launch struck the chandelier. Holding right for the first 1.5 s in Krasj broke café glass. The [park tests](../test/park-physics.test.mjs) show a scoring backflip. Scripted yellow and blue routes in Solvika Open both finished with five bullseyes.
- **Still to prove.** Test actual players on both input types. Save repeatable winning and near-miss inputs for each new campaign condition before setting the final requirements.

### Design guidance used

- Teach a move in a safe context before asking for precision. The steering rehearsal and village introductions apply [Examining Organic Tutorials](https://www.gamedeveloper.com/design/examining-organic-tutorials).
- Keep goals and prerequisites available on demand. The pause reminder and village counter follow [Xbox Accessibility Guideline 109](https://learn.microsoft.com/en-us/gaming/accessibility/xbox-accessibility-guidelines/109).
- Offer selectable help for the obstacle a player encounters, and communicate cues in multiple ways. See [XAG 108 on difficulty](https://learn.microsoft.com/en-us/gaming/accessibility/xbox-accessibility-guidelines/108) and [XAG 103 on sensory cues](https://learn.microsoft.com/en-us/gaming/accessibility/xbox-accessibility-guidelines/103).
- Combine automatic checkpoints, a player-controlled save action and inclusive playtesting, as recommended in the [Game Accessibility Guidelines](https://gameaccessibilityguidelines.com/intermediate/).
- Use small playtests to diagnose friction and separate them from quantitative audience research. See [Games User Research on playtest sample sizes](https://gamesuserresearch.com/how-many-players-do-i-need-for-a-playtest/).
