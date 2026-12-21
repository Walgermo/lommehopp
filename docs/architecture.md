# Architecture: the mode shell, the mode lifecycle and the main game's modules

Lommehopp is several games on one engine: Fjellside, Hoppbakke and Frikjøring (the main
page, `src/main.js`), Vannsklie (`src/pond`), Triksparken (`src/park`), Krasj
(`src/krasj`), Hytta (`src/krasj/hytta`), Fjordrush (`src/rush`) and Skistua
(`src/skistua`). Every one of them runs on the same application shell. A mode writes
only its own rules, view and UI. The loop, timing, pause, device loss, renderer policy
and debug hooks are shared.

This is the standard engine split between a **player loop** and the **game code**
(Unity's PlayerLoop, Babylon's `runRenderLoop`, the game loop in Nystrom's _Game
Programming Patterns_). Inside the loop, simulation uses Glenn Fiedler's **"Fix Your
Timestep"**: the shell accumulates real time, runs whole fixed ticks, and renders between
the last two ticks using an interpolation alpha.

## The shell (`src/core/shell.js`)

`createShell(mode, options)` returns a `Shell`. `shell.boot()` then does the following:

1. Calls `mode.load(shell)` behind the loading label. If it throws, `mode.fail` runs.
2. Listens for `visibilitychange`, `blur`, `resize`, `pagehide`, and `rendererlost` on
   the canvas.
3. Installs `window.__GAME__` (see below).
4. Starts `requestAnimationFrame`. When `autoStart: false` is set, `shell.start()` and
   `shell.stop()` drive it instead; Skistua uses this for its dialog.

Each frame runs these stages in order. Every stage is optional except `render`.

```
background(now, dt)            every frame, even when hidden or held (menus outside the game)
[held | lost | hidden → stop]  test hold, GPU device loss, hidden tab
pre(dt, now)                   pause screens, held films; true ends the frame
throttle(now) → ms             idle frame cap; 0 draws every frame, Infinity draws none
update(dt, now)                variable-rate logic before the ticks
while simulating() and due:    clock += dt · units · rate()
  stride()                     variable step threshold (Krasj and Hytta pace)
  canStep()                    for example, the run has not finished
  step() → BREAK | ABORT       one fixed tick: input, then physics
late(dt, now)                  HUD, audio, finish; false skips the draw
render(alpha, dt, now)         draw, interpolating by alpha between the last two ticks
```

Options cover the cases where modes used to fork the loop:

| Option        | Default | Used by                                                                        |
| ------------- | ------- | ------------------------------------------------------------------------------ |
| `dt`, `units` | 1, 1    | Tick clocks pass `units: HZ`. The main game passes `DT` and `1/SECOND`.        |
| `maxDelta`    | 0.1 s   | Caps a long frame, so a stall never runs a burst of ticks.                     |
| `pauseOnBlur` | false   | All games except Fjordrush and Skistua.                                        |
| `carry`       | true    | The main game sets it to false, so its touch idle throttle drops skipped time. |
| `autoStart`   | true    | Skistua sets it to false; the dialog opens and closes the loop.                |

These hooks replace the old per-mode loops:

- **Slow motion.** `rate()` scales clock time. The main game uses 0.5, 0.125, 0.24, 0.1
  and 0.075; Vannsklie review uses 0.5.
- **Pace.** `stride()` (Krasj, Hytta TV cuts) changes the step threshold. The ticks are
  the same physics ticks, run more or less often.
- **Phase changes inside a step.** `BREAK` stops stepping but still draws (Hytta's TV
  hit). `ABORT` drops the rest of the frame (Vannsklie practice feedback).
- **Split screen** (Fjordrush). The mode's `render` draws both views to the canvas
  itself; the shell does not care how a frame is drawn.

Rendering never feeds back into simulation. The shell gives `render` an alpha and nothing
else. Fixed steps see only input and the previous state, so a given input log replays
bit-identically (see [DETERMINISM.md](DETERMINISM.md)).

### The render host (`src/core/render-host.js`)

`createRenderHost(canvas, { tier, mobile, budget, ...rendererOptions })` wraps the GPU
policy every view needs:

- the renderer (`src/gpu/renderer.js`) and GPU timestamps (`?gpuStamp=1`);
- the adaptive-resolution frame budget (`src/gpu/frame-budget.js`);
- `viewport(camera, policy)`, which handles DPR and resize through `src/gpu/view-policy.js`;
- `shadows(scene, policy)`, the tiered shadow policy;
- `frame(phase, { locked, idle })`, called once per drawn frame. It feeds the budget and
  locks resolution for films and photos.
- `prewarm(scenes, draws)`, which compiles pipelines behind the loading label and honours
  `?prewarm=0`;
- `dispose()`.

A view returns its host, and the shell exposes `host.renderer` as `__GAME__.renderer`.

### Debug adapter (`window.__GAME__`)

Every mode gets the same adapter from `shell.installDebug()`. The shell owns `mode`,
`ready`, `state().hold`, `canvas`, `renderer`, `scenes` and `setPaused`. The mode adds
`state`, `camera`, `setScene` and its scene list. Writes need `?debug=1`. Tests, the
visual suite (`test/visual/scenes.mjs`) and `?bench=1` all use this one interface.
Fjordrush (`lobby`, `countdown`, `race`) and Skistua (`front`, `turned`, `side`, `close`)
now have adapters as well.

## The mode lifecycle, mode by mode

| Mode        | Entry                     | Notable hooks                                                     |
| ----------- | ------------------------- | ----------------------------------------------------------------- |
| Main game   | `src/game/loop.js`        | background (menus), rate (slow motion), throttle without carry    |
| Vannsklie   | `src/pond/main.js`        | pre (paused still), rate (review), `ABORT` on practice feedback   |
| Triksparken | `src/park/main.js`        | pre (held film or pause), throttle                                |
| Krasj       | `src/krasj/main.js`       | stride (pace), update (film seek, party), live simulating         |
| Hytta       | `src/krasj/hytta/main.js` | stride (TV-cut rate), `BREAK` on TV hit, render measures bench    |
| Fjordrush   | `src/rush/main.js`        | render only (split screen, own trial clock); pause on device loss |
| Skistua     | `src/skistua/app.js`      | `autoStart: false`, throttle 30/15 ms, pre while hidden           |

## Main game modules (`src/main.js` and `src/game/`)

`src/main.js` is the composition root. It imports the modules, builds the page (mode
picker, welcome, options, wardrobe, fjell practice), creates the scene and calls each
module's `bind…()` / `create…()` in order. It registers its own page-level services with
`provide(game, {...})` in `src/game/context.js` (a small service locator with lazy getters,
so nothing is read before it exists). Modules import each other directly. They reach the
page only through `game.x`.

| Module               | Owns                                                                              |
| -------------------- | --------------------------------------------------------------------------------- |
| `game/session.js`    | The run/session state object (`session.r`, `mode`, `frames`, `replay`, `post`, …) |
| `game/discipline.js` | The URL → discipline, and the **discipline table** (see below)                    |
| `game/loop.js`       | The shell, the stages above, and the pooled interpolated pose                     |
| `game/run.js`        | Run lifecycle: `change`, `reset`, `requestStart`, `drop`, `advance`, `coast`      |
| `game/controls.js`   | Keyboard, gamepad, touch and drag input                                           |
| `game/hud.js`        | `updateHud`, `liveCrash`                                                          |
| `game/results.js`    | `finish`: score, best, results dialog                                             |
| `game/board.js`      | Leaderboards, player name, score and fall submission                              |
| `game/replay.js`     | Replay cameras, the film, movie sharing                                           |
| `game/pause.js`      | Pause menu, the paused still with its orbit                                       |
| `game/review.js`     | `?review=` moderator playback                                                     |
| `game/share.js`      | Challenge links and cards                                                         |
| `game/debug.js`      | The main game's `__GAME__` scenes and the DEV diagnostics                         |
| `game/dom.js`        | `$`, `all`                                                                        |

### Discipline table

`discipline` (in `game/discipline.js`) is one strategy object per discipline: `race`,
`jump`, `fri` and `tur` (`tur` extends `fri`). It holds:

- `createRun` and `step`;
- `higherIsBetter`;
- `liveScore`, `progress` and `won`;
- the slow-motion `rate(slow)`;
- `finishHold`;
- `lapLabel` and `finishLabel`;
- the `menu` entry.

The game reads these fields instead of branching on `jump`, `free` and `endless`. To add a
discipline, add a row. The remaining `jump` and `free` checks guard features that only one
discipline has, such as the takeoff button, wind and freeride cues.

### Scene frame state

`scene.draw(frame)` takes one **frame state object** (a render packet) instead of
positional arguments. `scene.frame(run, mode, time)` resets a pooled object and returns it.
The caller then sets the optional fields (`post`, `replay`, `frames`, `shot`, `orbit`,
`intro`, `photo`, `demo`, `launch`). No allocation happens per frame. Prewarm and the film
build the same object.

## Adding a mode

1. Create `src/<mode>/main.js` and an HTML entry, following an existing mode.
2. Build the view with `createRenderHost(canvas, {...})`. Use `host.viewport(camera)` and
   `host.shadows(scene)`, call `host.frame(phase, { locked, idle })` once per drawn frame,
   and return the host.
3. Write the lifecycle:

   ```js
   import { createShell } from "../core/shell.js";
   const shell = createShell(
     {
       name: "mymode",
       async load() {
         view = await makeView(canvas);
         shell.host = view;
       },
       simulating: () => phase === "run",
       step() {
         state = step(state, input.read());
       }, // one fixed tick
       render: (alpha) => view.draw(pose.sample(state, alpha)),
       resize: () => view.resize(),
       pause: () => showPauseMenu(),
       debug: { state: () => snapshot(state), scenes: ["start", "air"], setScene },
     },
     { canvas, units: HZ, maxDelta: 0.1, pauseOnBlur: true },
   );
   shell.boot();
   ```

4. Name the debug scenes after gameplay moments. Add the page to `test/visual/scenes.mjs`
   and to the browser suite (`test/browser-suite.mjs`).
5. Keep simulation in pure functions of (state, input). Then golden replays and the
   determinism tests cover the mode.

The shell has no Three.js import. `test/shell.test.mjs` runs it in Node with a fake
window, document and rAF. It covers stepping, rate, stride, BREAK/ABORT, hold, device
loss, visibility and throttling, and checks tick-for-tick against the loops it replaced.
