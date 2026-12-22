# Testing

Five layers. One command runs them all on your machine, on a single build:

```sh
npm run verify              # everything: run it before merging
npm run verify -- --quick   # tests, static checks and build only
```

`tools/verify.mjs` keeps going after a failure, ends with a table of result and seconds per stage,
and exits 1 if any stage failed. To repeat only what failed, use the command in the table below
(`--only <name>` narrows the two browser layers).

GitHub (`.github/workflows/test.yml`) runs only the quick `game` job by itself, on pull requests
and on pushes to `main`; a new commit on a pull request cancels the run before it. The slow
`browser` and `visual` jobs start only by hand: Actions → Test and build → Run workflow. So a green
pull request says nothing about them: run `npm run verify` first.

| layer               | command                                    | what it covers                                                                           | GitHub job           |
| ------------------- | ------------------------------------------ | ---------------------------------------------------------------------------------------- | -------------------- |
| Unit and simulation | `npm test`                                 | `test/*.test.mjs`: physics, replays, server, policies, plus the repository checks below  | `game`               |
| Static checks       | `npm run check`                            | `tsc --checkJs` on the pure modules (ratchet), correctness-only ESLint                   | `game`               |
| Build               | `npm run build`                            | Vite build of every page                                                                 | `game`               |
| Browser checks      | `node tools/browser-suite.mjs`             | `test/*.browser.mjs`, `tools/check-*.mjs`, `tools/playtest-ready.mjs` in headless Chrome | `browser` (2 shards) |
| Visual regression   | `npm run test:visual`                      | screenshots of named scenes in every mode against `test/visual/baselines/`               | `visual`             |

The browser and visual suites run headless Chrome. On a hosted runner it has no GPU, and the visual
suite asks for software rendering everywhere: it renders with SwiftShader, on the **WebGL
backend** of `WebGPURenderer`. Everything in the browser and visual layers is chosen to be
reliable there. WebGPU-specific behaviour still needs a real
GPU (`npm run test:gpu` on a Mac).

## Repository checks inside `npm test`

- `test/unused-modules.test.mjs` walks the import graph (static and literal dynamic imports,
  `?raw`, CSS `@import`/`url()`, `new URL(…, import.meta.url)`) from the HTML pages, the root
  `*.mjs` server files and `api/`. Any file under `src/` that nothing loads fails the test.
  Delete it, or add it to `allowed` in the test with the reason it stays. Two entries today:
  `src/gpu/three-addons.js` (staged for the renderer) and `src/rush/snow-light.js` (GLSL-era
  string snippets imported only by `test/rush-snow-light.browser.mjs`: a deletion candidate
  for the Fjordrush owner).
- `test/i18n-keys.test.mjs` keeps the English dictionaries in step with the Norwegian source
  text that serves as the key (`src/i18n.js`):
  - every literal `t('…')`/`tr('…')` key (under whatever name a file imports `t` as) has an
    entry in `src/en.json` or in the extra dictionary its mode passes to `translatePage`
    (`src/rush/en.json`, `src/krasj/en.json`, the inline `english` in `src/park/coach.js`,
    `tourWords` in `src/pond/tour.js`);
  - every static text node and translatable attribute (`aria-label`, `title`, `alt`,
    `placeholder`, …) in the HTML pages has an entry (names that read the same in English
    are listed in `same`; `translate="no"` opts out; `hytta.html` is excluded because Hytta
    picks languages inline with `say(no, en)`);
  - every entry is still used: its text occurs in `src/`, a page or the server (server
    errors reach players via `t(error.message)`); keys the code composes at run time are
    listed in `composed`;
  - placeholders `{0}` match between key and value.
    Adding a key correctly means adding the Norwegian text and its English entry; nothing else.
    At the time of writing: 920 literal `t()` calls (711 distinct keys), 727 static page texts
    and attributes (461 distinct), 1 446 entries (1 388 in the four JSON files, 58 inline).
    Initially 2 page texts were missing (the Krasj multiplayer paragraphs of the game guide;
    translated now) and 23 entries were unused (removed); no `t()` key was missing.
- `test/browser-suite.test.mjs` makes sure every browser check is either in the suite or
  in the quarantine list with a reason (see below), so a new check cannot be left out silently.
- `test/visual-diff.test.mjs` tests the image metric used by the visual suite.

## Static checks: `npm run check`

`jsconfig.json` type-checks, with TypeScript (`checkJs`, no emit, not strict), the physics
modules (`src/physics.js`, `jump.js`, `fall.js`, `contact.js`, `sluff.js`, `freeride.js`,
`wild.js`, park/pond/krasj physics, `src/rush/course.js`), the GPU policy files
(`src/gpu/detect.js`, `frame-budget.js`, `reflection-policy.js`, `view-policy.js`), goals,
rewards, ranking, and every server-side `*.mjs`, plus whatever they import (72 files).

The code was never type-checked, so 94 errors exist today. They are recorded in
`types/tsc-baseline.txt` (file, code and message; no line numbers, so unrelated edits do not
churn it). `tools/typecheck.mjs` fails only on errors that are not in the baseline. After
fixing some, run `npm run check -- --update` to shrink it; never grow it to get green.
To widen coverage, add files to `include` in `jsconfig.json` and update the baseline once.

`types/records.d.ts` documents the records that cross module boundaries: the ski run state
from `createRun()` (`Run`), input logs (`InputLog`, `[tick, direction]` pairs and the
direction encoding), score submissions and verified results. Use them from JSDoc:
`/** @param {import('../types/records.js').Run} r */`. `types/contracts.js` assigns the real
`createRun()`/`step()` results to these types, so `npm run check` fails when they drift.

`eslint.config.js` enables only correctness rules (`no-undef`, `no-dupe-keys`,
`no-unreachable`, `no-const-assign`, `valid-typeof`, …); formatting stays with Prettier.
It passes on the whole repository; the only configuration needed was declaring the page
globals that `page.evaluate()` callbacks in tests and tools use (`__GAME__`, …).

## Browser checks

`test/browser-suite.mjs` is the single list: `suite` (runs, with a shard for the GitHub job) and
`quarantine` (does not, with the reason). `tools/browser-suite.mjs` runs the checks one at a
time (SwiftShader is CPU-bound; running them in parallel only slows each one down), writes
a pass/fail/duration table to `artifacts/browser-suite/browser-suite.md` and the job summary,
and keeps each check's log. The GitHub job uploads them as artifacts.

```sh
npm run build
node tools/browser-suite.mjs                 # the whole suite
node tools/browser-suite.mjs --shard 1/2     # one shard, as the GitHub job does
node tools/browser-suite.mjs --all           # suite + quarantined, for a survey
node tools/browser-suite.mjs --only pond,park --skip '/^webgpu$/'   # ad hoc
```

Most `*.browser.mjs` tests run a `webgpu` and a `webgl` subtest. Without a GPU the WebGPU
half fails by design (it asserts a native adapter), so suite entries pass
`skip: '/^webgpu$/'`, which becomes Node's `--test-skip-pattern`: the WebGL half still runs.
No test file is edited or weakened for this.

### Survey (headless Chrome 158, SwiftShader, 4 shared cores)

Each check run on its own, 2026-12-21, while five other agents shared the 4 cores (load
average 13-18), so the timings are pessimistic and timeouts may be load-induced. "as is"
runs both backends; "WebGL only" skips the `webgpu` subtests.

| check                              | as is                                | WebGL only / rerun                                                 | in CI                                                                                |
| ---------------------------------- | ------------------------------------ | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| test/caldera.browser.mjs           | pass 2.7 s                           |                                                                    | yes                                                                                  |
| test/forest.browser.mjs            | pass 6.1 s                           |                                                                    | yes (WebGL only; WebGPU rewind flake known from earlier work did not reproduce here) |
| test/freeride-follow.browser.mjs   | pass 7.6 s                           |                                                                    | yes                                                                                  |
| test/hytta-mobile.browser.mjs      | fail 178.9 s (WebGL timeout)         | fail 186.5 s                                                       | quarantined                                                                          |
| test/hytta.browser.mjs             | fail 394.3 s                         | fail 240.1 s (WebGL entry test passes; Metal Max and Extreme fail) | quarantined                                                                          |
| test/krasj-cinematic.browser.mjs   | fail 19.0 s (WebGPU)                 | pass 14.8 s                                                        | yes                                                                                  |
| test/krasj-hrc.browser.mjs         | fail 3.9 s (WebGPU)                  | pass 3.6 s                                                         | yes                                                                                  |
| test/krasj-rivals.browser.mjs      | pass 26.6 s                          |                                                                    | yes                                                                                  |
| test/krasj-sightline.browser.mjs   | fail 5.7 s (WebGPU)                  | pass 2.4 s                                                         | yes                                                                                  |
| test/lens-coverage.browser.mjs     | fail 9.7 s (WebGPU)                  | pass 5.4 s                                                         | yes                                                                                  |
| test/park-coach.browser.mjs        | fail 56.8 s (both)                   | fail 38.9 s, 59.4 s (WebGL timeout)                                | quarantined                                                                          |
| test/park-piste.browser.mjs        | fail 8.3 s (WebGPU)                  | pass 6.9 s                                                         | yes                                                                                  |
| test/park-print.browser.mjs        | fail 21.3 s (WebGPU)                 | pass 18.3 s                                                        | yes                                                                                  |
| test/pause-menu.browser.mjs        | pass 107.6 s                         |                                                                    | yes                                                                                  |
| test/pond-events.browser.mjs       | fail 101.8 s (WebGPU)                | pass 81.9 s                                                        | yes                                                                                  |
| test/pond-spray.browser.mjs        | pass 4.3 s                           |                                                                    | yes                                                                                  |
| test/pond-wake.browser.mjs         | fail 7.4 s (WebGPU)                  | pass 7.9 s                                                         | yes                                                                                  |
| test/renderer-recovery.browser.mjs | pass 6.4 s                           |                                                                    | yes                                                                                  |
| test/rock-sound.browser.mjs        | pass 2.5 s                           |                                                                    | yes                                                                                  |
| test/rush-finish.browser.mjs       | pass 132.6 s                         |                                                                    | yes                                                                                  |
| test/rush-particles.browser.mjs    | pass 7.6 s                           |                                                                    | yes                                                                                  |
| test/rush-snow-light.browser.mjs   | pass 2.6 s                           |                                                                    | yes                                                                                  |
| test/rush-sound.browser.mjs        | pass 3.5 s                           |                                                                    | yes                                                                                  |
| test/rush-terrain.browser.mjs      | fail 15.0 s (WebGPU)                 | pass 9.1 s                                                         | yes                                                                                  |
| test/screen-reflection.browser.mjs | fail 10.9 s (WebGPU)                 | pass 4.0 s                                                         | yes                                                                                  |
| test/sky-fog-whiteout.browser.mjs  | pass 15.3 s                          |                                                                    | yes                                                                                  |
| test/snowfall.browser.mjs          | pass 5.8 s                           |                                                                    | yes                                                                                  |
| test/terrain-light.browser.mjs     | fail 24.0 s (WebGPU)                 | pass 7.9 s                                                         | yes                                                                                  |
| test/touch-controls.browser.mjs    | fail 156.7 s (hytta subtest timeout) | pass 92.8 s                                                        | yes, hytta subtest skipped                                                           |
| test/toy-reflection.browser.mjs    | pass 31.0 s                          |                                                                    | yes                                                                                  |
| test/water-mirror.browser.mjs      | fail 16.7 s (WebGPU)                 | pass 6.0 s                                                         | yes                                                                                  |
| test/water-prewarm.browser.mjs     |                                      | pass 40 s                                                          | yes                                                                                  |
| tools/check-krasj-room.mjs         | fail 27.0 s (asserts WebGPU)         |                                                                    | quarantined                                                                          |
| tools/check-language.mjs           | fail 19.2 s (#welcome timeout)       | pass 36.9 s                                                        | yes                                                                                  |
| tools/check-mobile.mjs             | fail 32.5 s                          | fail 52.5 s                                                        | quarantined                                                                          |
| tools/check-modes.mjs              | fail 19.6 s                          | fail 87.5 s                                                        | quarantined                                                                          |
| tools/check-music.mjs              | fail 10.9 s                          | fail 8.2 s                                                         | quarantined                                                                          |
| tools/check-park-audio.mjs         | pass 259.0 s                         |                                                                    | yes                                                                                  |
| tools/check-park.mjs               | pass 123.1 s                         | fail 37.9 s (third trick differs)                                  | quarantined (flaky)                                                                  |
| tools/check-pond.mjs               | fail 23.6 s                          | fail 84.4 s                                                        | quarantined                                                                          |
| tools/check-profile.mjs            | fail 15.1 s                          | fail 11.3 s (layout assertion)                                     | quarantined                                                                          |
| tools/check-recovery.mjs           | fail 13.1 s                          | fail 11.1 s                                                        | quarantined                                                                          |
| tools/check-rendering.mjs          | timeout 480 s                        |                                                                    | quarantined                                                                          |
| tools/check-review.mjs             | fail 39.5 s                          | fail 33.3 s                                                        | quarantined                                                                          |
| tools/check-rush-profile.mjs       | fail 16.4 s                          | fail 147.2 s                                                       | quarantined                                                                          |
| tools/check-seo.mjs                | fail 2.2 s (deterministic)           |                                                                    | quarantined                                                                          |
| tools/check-start.mjs              | fail 8.7 s (deterministic)           |                                                                    | quarantined                                                                          |
| tools/check-workshop.mjs           | fail 15.3 s (#welcome timeout)       | pass 62.1 s                                                        | yes                                                                                  |
| tools/playtest-ready.mjs           | pass 211.4 s                         |                                                                    | yes                                                                                  |

32 of 48 ran in CI at the time; the lists in `test/browser-suite.mjs` are current.

A full CI-style run of both shards at moderate load (load average ~3 on 4 cores): shard 1
took 360 s and shard 2 255 s of test time, all passing except `check-park` (since
quarantined); after moving `check-workshop` to shard 2 they hold about 296 s and 281 s. With `npm ci` and the
build, each `browser` job should take about 6-8 minutes on a 4-core runner, in parallel
(estimate from local runs, not yet measured on GitHub Actions).

### Quarantine

The authoritative list, with one reason per check, is `quarantine` in
`test/browser-suite.mjs`. In short:

- **Needs a GPU.** `tools/check-krasj-room.mjs` asserts the WebGPU backend;
  `tools/check-rendering.mjs` renders every mode on both backends (over 8 minutes; it runs
  WebGL-only locally with `RENDERER=webgl`). The `webgpu` subtests of the suite's tests are
  skipped rather than quarantined.
- **Too slow for their hard-coded timeouts on SwiftShader.** `test/hytta.browser.mjs`
  (Metal Max benchmark result within 120 s; Extreme finds no red rider pixels at the chimney
  exit), `test/hytta-mobile.browser.mjs`, `test/park-coach.browser.mjs`,
  `tools/check-mobile.mjs` (3.9 fps), `check-modes`, `check-music`, `check-pond`,
  `check-rush-profile`. These are candidates for a longer timeout or a lighter scene, which
  is a change to the checks themselves.
- **Flaky.** `tools/check-park.mjs` holds keys for real-time 140 ms windows; on slow frames the
  third trick comes out differently (passed once, failed once).
- **Fail on main regardless of speed.** `check-seo` (the sitemap gained `/krasj.html` in #50
  and `index.html`/`krasj.html` have no `robots` meta), `check-start` (its `AudioNode.connect`
  hook never sees the destination, so `window.level` is undefined: the audio graph changed
  under it), `check-profile` (`#pickerProfile span` overflows its button, after a first run
  that timed out), `check-recovery` and `check-review` (`#welcome` is visible but never
  passes Playwright's visible/enabled/stable check in time).

To bring a check back: fix it, run `node tools/browser-suite.mjs --only <name>` twice, move it
from `quarantine` to `suite` with a shard.

## Visual regression: `npm run test:visual`

`tools/visual.mjs` builds nothing itself; the npm script runs `vite build` first. It serves
`dist/` with the in-memory server and renders the scenes listed in `test/visual/scenes.mjs`:

| page                                           | scenes                                   |
| ---------------------------------------------- | ---------------------------------------- |
| Fjellside `/?`                                 | ready (menu), active-play, finish, crash |
| Hoppbakke `/?hopp`                             | active-play (in-run), air                |
| Frikjøring `/?fri=123456`                      | touchdown                                |
| Triksparken                                    | approach, lip, air                       |
| Vannsklie                                      | approach, skim, shore                    |
| Krasj                                          | ready, bridge, cafe                      |
| Hytta                                          | crest, lip, impact                       |
| Skistua (workshop dialog from the mode picker) | as opened, front, close                  |
| Fjordrush                                      | lobby as loaded, countdown, race         |

Determinism comes from: Playwright's fake clock installed at 2026-02-08 09:18 Oslo time and
paused at a fixed offset before any scene is drawn (so `performance.now()`, `Date`, timers
and `requestAnimationFrame` are identical whatever the load took), seeded `Math.random`,
`vaer=sol`, `grafikk=kvalitet`, `renderer=webgl`, reduced motion, `nb-NO`, a 1280×720
viewport at device scale factor 0.5 (so the canvas is 640×360), and the named debug scenes
(`window.__GAME__.setScene` with `?debug=1`) with the draw loop held. Scenes of one page run
in order on one page load; `--only` therefore selects whole pages, never single scenes.

Baselines are 640×360 PNGs with 5 bits per channel (21 files, 2.9 MB). Comparison
(`tools/visual-diff.mjs`) quantizes the new frame the same way, then fails when more than
0.1% of pixels differ by more than 16 levels in any channel, or when any 8×8 block (half-block
stride) differs by more than 12 levels on average. The second measure catches a missing
object or a moved shadow that covers a tiny share of the frame, while isolated shimmering
pixels average out. On failure it writes `artifacts/visual/<scene>.{expected,actual,diff}.png`
and `artifacts/visual/report.html`/`report.md` (uploaded by the GitHub job).

A full run (build included) took 4 min 40 s locally at moderate load; Vannsklie is 172 s of
that, because its debug scenes redraw the water every 8 ticks to rebuild the wake history.
Every scene matched its baseline exactly or within 16 levels on a handful of pixels.

### Determinism

Three full runs (`node tools/visual.mjs --repeat 3`), worst run-to-run difference per scene:

| scene                 | pixels >16 levels | worst 8px block mean | max channel diff |
| --------------------- | ----------------: | -------------------: | ---------------: |
| fjellside-ready       |            0.002% |                  1.5 |               35 |
| fjellside-active-play |            0.006% |                  4.9 |               57 |
| fjellside-finish      |            0.006% |                  3.8 |               34 |
| fjellside-crash       |            0.000% |                  0.0 |                0 |
| hoppbakke-active-play |            0.000% |                  0.0 |                0 |
| hoppbakke-air         |            0.000% |                  0.0 |                0 |
| frikjoring-touchdown  |            0.000% |                  0.0 |                0 |
| triksparken-approach  |            0.000% |                  0.0 |                0 |
| triksparken-lip       |            0.000% |                  0.0 |                0 |
| triksparken-air       |            0.000% |                  0.0 |                0 |
| vannsklie-approach    |            0.000% |                  0.0 |                0 |
| vannsklie-skim        |            0.000% |                  0.0 |                0 |
| vannsklie-shore       |            0.000% |                  0.0 |                0 |
| krasj-ready           |            0.000% |                  0.1 |                5 |
| krasj-bridge          |            0.000% |                  0.0 |                0 |
| krasj-cafe            |            0.000% |                  0.0 |                0 |
| hytta-crest           |            0.215% |                 50.7 |               87 |
| hytta-lip             |            0.439% |                 89.8 |              104 |
| hytta-impact          |            0.239% |                 48.2 |               61 |
| skistua-page          |            0.000% |                  0.0 |                0 |
| fjordrush-page        |            0.000% |                  0.0 |                0 |

(frikjoring-touchdown also matched across the three runs; its stored baseline was re-rendered afterwards because it had been made with a different scene before it on the page.)

Outside Hytta, the worst spread was 0.006% of pixels over 16 levels and a 4.9 block mean;
the defaults leave ~15x and ~2.5x headroom. The Hytta scenes vary in the glow behind the
windows (source not found; candidates are the fireplace/television video textures, which
the fake clock does not drive), so `hytta` has a per-page tolerance that only catches large
changes. Fixing that is a task for the Hytta owner.

Since wave 2, `triksparken-approach` also flips between two shadow states from one
invocation to the next (1.9% of pixels, block mean 74, the same on three r187 and r188),
while `lip` and `air` on the same page stay identical. It is the first scene on its page,
so the suspect is load timing before the first jump. Until that is fixed, a lone failure
there is not a regression; look at the diff image before updating.

`__GAME__.setScene` advances the renderer's frame (`renderer.updateFrame()`) before it jumps.
three r188 updates shadow maps and skeletons once per camera and frame, and with the draw loop
held the frame never moves, so without it a jump drew with the previous scene's shadows.
Baselines made before this (wave 2 and earlier) had such stale shadows in `fjellside-finish`,
`fjellside-crash`, `krasj-cafe` and `hoppbakke-air`; they were refreshed with the r188 bump.

### Updating baselines

After an intended visual change (and after merging other rendering work):

```sh
npm run test:visual -- --update
```

Review `git diff --stat test/visual/baselines` and the images before committing. When only one
mode changed, add `--only <mode>`.

Baselines are made on the Mac that runs `npm run verify` (Apple Silicon, installed Chrome) since
22 December 2026; before that GitHub's Linux runner made them. SwiftShader draws the 3D scenes the
same on both, but text does not match: macOS smooths fonts differently and has its own arrow
glyphs, which put 20 of 25 scenes over the limit (0.2-2.9% of pixels). A big Chrome update can shift
them again. If `visual` fails on an unchanged `main` and the diff images show only text, re-render.

For the same reason the manual GitHub `visual` job is expected to report text differences against
these baselines. Run it with **update-baselines** ticked (Actions → Test and build → Run workflow)
to get the Linux renders as the `visual-baselines` artifact, for a comparison or to move the
baselines back to Linux; do not mix images from the two in one commit.

### Adding a scene

Add the name to a page in `test/visual/scenes.mjs` (it must be in that mode's
`__GAME__.scenes`), run with `--update --only <mode>`, look at the image, commit. Keep the
total under ~3 MB. Every mode gets the same adapter from the mode shell (`scenes`, `setScene`, `setPaused`;
see [architecture.md](architecture.md)); `null` in a page's list captures the view as
loaded, before any named scene. New scenes have no baseline until someone runs `--update`.

## Local run (Apple Silicon Mac, 22 December 2026)

On an 18-core Mac shared with other work the browser suite takes one to three minutes. Two checks failed
on an unchanged `main` although they pass on GitHub:

- `test/gamepad.browser.mjs` released A and pressed it again before the next frame polled the
  pad, so the game never saw the release. The test now waits between the presses.
- `det tanh` in `test/det-math.test.mjs` allowed 1 ulp between `src/core/det-math.js` and the engine's
  `Math.tanh`. The two round differently for a few inputs on Apple Silicon (Node 20, 24 and 26 alike),
  by up to 3 ulp. Neither is the more accurate one: both are up to about 2.1 ulp from the exact value.
  The test now compares with exact values and allows 2.5 ulp, for `tanh` only.

## First run on GitHub Actions (PR 80, 21 December 2026)

The hosted runner is slower than the container the survey above was made in. Six checks moved to
the quarantine list in test/browser-suite.mjs after that run: check-park-audio, playtest-ready,
pond-events, check-language and check-workshop (hard-coded waits too short for the runner) and
golden-engines (a real Chrome-versus-Node divergence, see docs/DETERMINISM.md). The visual job now
gives clicks and screenshots 180 s.
