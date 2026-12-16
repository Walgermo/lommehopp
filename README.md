# Lommehopp

**[Play at lommehopp.com](https://lommehopp.com/)** · [Norsk spillguide](docs/GUIDE.md) · [Run locally](#run-locally) · [Hosting](SERVER.md)

A Norwegian browser game about a rubber ski jumper on a single 21 cm metal ski. Move the toy a few centimetres at the start and the same downhill run can end in a record, a clean jump or a face full of powder.

[![A red ski jumper between Norwegian flags at the start of Granskaret in the morning sun](docs/granskaret.jpg)](https://lommehopp.com/?vaer=morgen)

## Pick a challenge

| Mode | How to play |
| --- | --- |
| [**Fjellside** · Downhill](https://lommehopp.com/) | Race the clock down Granskaret. Try a straight run from the middle, then move 32 cm left to catch the icy channel. |
| [**Hoppbakke** · Ski jumping](https://lommehopp.com/?hopp) | Pick one of 19 start gates. Tap **Sats** or press Space once just before the edge. Adjust the ski in flight and land upright. The red line marks 3 metres. |
| [**Frikjøring** · Freeride](https://lommehopp.com/?fri) | Choose your own line above the tree line on a steep Norwegian mountainside. Link turns, near misses and landings for up to ten minutes. A new mountain appears each day at midnight in Oslo. Share the six-digit mountain code to ride the same terrain again. |

| [Hagehoppet · in flight](https://lommehopp.com/?hopp) | [Ravnhøa · night run](https://lommehopp.com/?fri=123456&natt) |
| --- | --- |
| [![The jumper sailing past a measuring tape at Hagehoppet](docs/hagehoppet.jpg)](https://lommehopp.com/?hopp) | [![A headlamp lighting the snow below the northern lights on Ravnhøa](docs/ravnhoa.jpg)](https://lommehopp.com/?fri=123456&natt) |

The game is in Norwegian. Use a WebGL 2 browser with a keyboard or touch controls. On a touchscreen, drag to choose your start, tap **Slipp hopperen** to drop and press either side of the slope to steer.

In Fjellside and Frikjøring, tap **Hopp** beside the right arrow to jump. Hold it to lift the ski tip in the air, slide up to lower it and release to stop adjusting. You can keep steering with your other thumb. In **Hoppbakke**, the arrow shows where the wind blows. All players face the same wind at the same point on the hill. The leaderboard adds distance, the three counting judges’ marks and wind compensation. The red 3 m line is worth 60 points. Earlier distance-only records are under **Lengdearkiv**.

All modes share a separate **Beste fall** leaderboard. The server replays the impact and scores tumble distance, rotation and impact speed. A flight bonus rewards peak clearance and horizontal distance in the air after the crash. Landing headfirst multiplies the fall score by 1.5. In Frikjøring, **Lengste hopp** ranks the longest landed jump per player on each mountain for the day, week and all time. The server derives centimetres from the same verified run as the points. A lower-scoring run can set a distance record. Updated terrain uses a separate leaderboard so competitors ski the same obstacles. Earlier runs retain their original terrain for review.

### Keyboard controls

| Key | Action |
| --- | --- |
| **← / →** | Choose the start position or gate, then lean during a run. |
| **Space** | Drop the jumper. Press again to hop off the snow or time your takeoff in Hoppbakke. |
| **↑ / ↓** | Lower or raise the tip of the ski in flight. |
| **Esc** | Pause, or skip a replay or crash sequence. |
| **R** | Return to the start and reposition the jumper. |
| **H / G / T** | At the start, open help, graphics and weather, or the leaderboard. |
| **B** | Toggle both menu and freeride music. |
| **P / F / K** | After a run, watch the replay, crash or highlights. |
| **D** | Share a valid result as a challenge. |

Tap, click or press Enter or Space to enable audio and choose a mode. Use the arrow keys and Enter or tap a preview. Direct links to a mode or challenge skip the picker. “Fjorden at Dusk” starts at one of eight musical phrases before a run and on the results screen. Space releases the jumper after you choose a starting position.

Try [Ravnhøa](https://lommehopp.com/?fri=123456) with headphones. Hold a long turn in deep snow and listen for loose snow behind you. As it closes in, the music fades down. Release the turn when **Løssnø · Rett opp** appears to give the jumper a chance to recover.

In Frikjøring, open **Vær og grafikk → Låt i bakken** before a run or while paused. **Automatisk** rotates through “Fjord Breakbeat” and both versions of “Half-Down the Slope” between runs. Pick a specific track to keep it for every run. Your browser remembers the choice. Each track loops during the run. Press **B** to toggle music separately from sound effects.

## Run locally

Use Node.js 24.20 or newer and npm. The repository includes the exported models, shaders and sound files. Blender is only needed to edit the models.

```sh
git clone https://github.com/Walgermo/lommehopp.git
cd lommehopp
npm ci
npm run dev
```

Open the URL printed by Vite. The development leaderboard lives in memory and resets when you stop the server.

To run the tests and try the production build with a persistent SQLite leaderboard, stop Vite and run the following commands.

```sh
npm test
npm run build
npm start
```

Open [127.0.0.1:4173](http://127.0.0.1:4173/). Leaderboards and challenge previews need the server routes as well as the files in `dist/`. See [SERVER.md](SERVER.md) for deployment and storage options.

Run `node tools/touch-check.mjs` after building to test touch controls and automatic scoring in Chrome with an isolated in-memory database.

## Inside the game

- **Physics.** [The simulation](src/physics.js) samples the snow under both ski edges. The [loose snow model](src/sluff.js) transfers momentum between moving snow and the toy. The physics are tuned for play at miniature scale.
- **Terrain.** [Freeride](src/wild.js) generates the slope in sections from the mountain code. The same code reproduces the snow, cliffs and obstacles for a challenge.
- **Graphics and audio.** [Three.js and GLSL](src/scene.js) render the mountain, tracks and changing light. [Web Audio](src/sluff-sound.js) positions the moving snow relative to the jumper's head.
- **Competition.** The [server](server.mjs) replays the starting position and timed inputs to calculate each result. The game remembers your public nickname and automatically saves your best result each Oslo day. Select the trophy to change names or see daily, weekly and all-time rankings. Challenge links omit your name.

## Fair play and replays

Play without an account. A private guest code protects your nickname after your first verified run. To move to another device, open the trophy, edit your nickname and choose **Flytt spiller**. Save the code before clearing browser storage. Anyone with the code can use your nickname.

The server checks signed attempts and replays the steering inputs. Unusual results wait for review. See [moderation and data retention](SERVER.md#resultatkontroll). To exercise the private review flow, run `node tools/check-review.mjs` after building. The test uses an isolated local database.

During replay, press **C** or tap the camera button to cycle between automatic cuts, drone, ski-mounted action and follow views. Reduced motion disables automatic cuts.

After a successful jump, the results stay open while a side camera and a low snow camera replay the flight and landing. The replay respects reduced motion and never submits another score.

## Contributing

For a gameplay bug, include the mode, start position or gate, mountain code if relevant, and the inputs that triggered it. For a visual issue, include the browser, device and graphics preset. When changing physics, add a reproducible case in [test/](test/) and run `npm test` and `npm run build`.

The [Norwegian guide](docs/GUIDE.md) covers scoring, graphics profiles, the simulation and rebuilding the Blender models and soundtrack.

## Credits and license

The original code is available under the [MIT License](LICENSE). The project uses Three.js, Gökay Aydoğan’s [shader-skills](https://github.com/gokayfem/shader-skills) and [glsl-studies](https://github.com/gokayfem/glsl-studies), and field recordings including Lydmakeren’s snow audio from Vossestrand. See [third-party credits](THIRD_PARTY.md) and [license notices](public/NOTICE.txt) for individual terms and sources.
