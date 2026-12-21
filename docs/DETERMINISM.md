# Cross-engine determinism

Every mode is a fixed 120 Hz simulation replayed from an input log. The Node
server re-simulates browser runs to verify leaderboard scores (server.mjs
`validate`/`validateCourse`, rooms.mjs for Fjordrush). That only works if the
browser and the server compute the same numbers. `+ - * /` and `Math.sqrt` are
exact in IEEE 754 and identical everywhere (JavaScript also forbids fused
multiply-add contraction). The transcendental functions are not:
ECMAScript calls `Math.sin`, `cos`, `exp`, `tanh`, `atan`, `atan2`, `acos`,
`hypot` and `pow` (and so the `**` operator) "implementation-approximated",
and engines use different libraries.

## Tools

| What | Where |
|---|---|
| Golden input logs with pinned results and state hashes | `test/golden/*.json`, `test/golden.test.mjs` |
| Re-record or re-pin the logs | `node test/golden/record.mjs [--repin]` |
| Replay the logs in Node or Bun | `node tools/determinism/check.mjs`, `bun tools/determinism/check.mjs` |
| Replay the logs in Chromium, Firefox and WebKit | `node --test test/golden-engines.browser.mjs` |
| Static audit of the Math calls each simulation reaches | `node tools/math-audit.mjs` |
| Opt-in deterministic Math | `src/core/det-math.js`, `test/det-math.test.mjs` |

`check.mjs` flags: `--det-math` swaps in `src/core/det-math.js` before the
simulations load; `--lower` compiles `**` to `Math.pow` (rolldown, ES2015
target) so a swapped `Math.pow` reaches every power; `--det-pow` also swaps
`Math.pow`; `--hashes` prints the final-state hash of every log.

The golden pins are bit-exact for the engine that made them (fingerprint in
`test/golden/engine.json`, currently Node 22.23 / V8 12.4). On an engine whose
Math differs (`engineFingerprint()` in `test/golden/replay.mjs`), the golden
test still requires every integer (ticks, times, scores, hits, fall points)
and outcome to match, and fractional values within 1e-6 relative.

## Audit (`node tools/math-audit.mjs`)

Static counts of non-exact Math calls in the modules each simulation imports
(`**` counted separately because it cannot be swapped at run time):

| Mode | modules | non-exact Math calls (static count) |
|---|---|---|
| Fjellside | 3 | sin×34 cos×25 hypot×19 atan×5 \*\*×4 atan2×2 exp×2 tanh×1 |
| Ragdoll fall | 10 | sin×55 cos×41 hypot×32 atan×12 exp×9 \*\*×6 atan2×4 tanh×2 |
| Hoppbakke | 5 | sin×47 cos×35 hypot×23 atan×10 exp×5 \*\*×4 atan2×3 tanh×1 |
| Frikjøring/Tur | 4 | sin×42 cos×29 hypot×20 \*\*×6 atan×5 exp×3 tanh×2 atan2×2 |
| Tur terrain | 5 | sin×66 cos×37 hypot×21 \*\*×7 tanh×5 atan×5 exp×3 atan2×2 |
| Triksparken | 1 | atan×5 cos×3 \*\*×2 hypot×1 |
| Vannsklie | 1 | \*\*×3 atan×3 exp×1 cos×1 |
| Krasj | 5 | atan×4 hypot×2 sin×2 \*\*×1 cos×1 |
| Krasj (legacy) | 2 | atan×3 hypot×1 |
| Hytta | 7 | sin×17 hypot×11 cos×10 \*\*×8 atan×3 atan2×1 |
| Fjordrush | 14 | hypot×45 sin×45 cos×31 \*\*×22 atan×6 atan2×4 exp×4 tanh×2 |
| Fjordrush course | 3 | sin×27 cos×14 hypot×6 \*\*×2 tanh×1 |

The ragdoll (`src/fall.js`, `fall-score.mjs`) also goes through three.js:
Euler/Matrix4 rotations (sin, cos) when the rig is posed, and
`Quaternion.angleTo` (acos) in the fall meter, whose rotation total is scored.
`x ** 2` is exact everywhere we measured (V8 and JavaScriptCore both return
`x * x`); `** 3`, `** 4`, `** 8`, `** 0.8` and non-literal exponents are not.

## Measurements (December 2026, this container)

Golden logs: 32 (Fjellside 6, Hoppbakke 5, Frikjøring 3, Tur 2, Triksparken 3,
Vannsklie 4, Krasj 3 + legacy 1, Hytta 3, Fjordrush 2), including 5 ragdoll
falls. "Bit-identical" compares the final state hash and, for falls, the
settled ragdoll hash.

| Engine | native Math | with det-math (no pow) | det-math + det pow, `**` lowered |
|---|---|---|---|
| Node 22.23.5 (V8 12.4), pinning engine | 32/32 | 32/32 (unchanged) | 27/32 vs pins |
| Bun 1.4.4 (JavaScriptCore) | 7/32 | 25/32 | equal to Node in this mode: 32/32 |
| Chrome 158.0.8127.88 (V8), headless | 11/32 | not measured separately | equal to Node in this mode: 32/32 |
| Firefox (SpiderMonkey), WebKit | not run: `npx playwright install firefox webkit` is blocked here (403) | | |

Findings:

- **Engines disagree today.** JavaScriptCore differs from Node in the final
  state of 25 of 32 logs, Chrome 158 in 21 of 32. The drift is in the last
  bits: positions differ by about 1e-10 after a run, and under
  JavaScriptCore the settled ragdoll pose differs in all 5 falls. In all 32 logs, on all three engines, every
  score, time, tick count, outcome and fall score still matched. That is
  luck of these logs, not a guarantee: a run that ends within a rounding
  error of a gate, a tree or a landing threshold can flip, and the server
  would then reject or rescore an honest Chrome or Safari run.
- **Chrome and Node no longer share a libm.** Chrome 158's V8 returns
  different `sin`, `cos`, `exp`, `expm1`, `atan`, `atan2`, `acos` and `pow`
  results from Node 22's V8 for 3–18 % of random arguments (`hypot`
  matched; `tanh` differed in 4 of 100 000). Node 22's V8 still uses the fdlibm algorithms. Node 24
  (CI and the Docker image) was not available here and may behave like
  either; if it differs from the pins, `test/golden.test.mjs` falls back to
  the score-level check automatically and says so in its diagnostics.
- **det-math reproduces Node 22's V8 exactly** for sin, cos, exp, expm1,
  tanh, atan, atan2, acos and hypot (0 differing results in 200 000+ random
  arguments each; 32/32 golden logs unchanged with it installed). So under
  the current pins, swapping these functions changes nothing on the server.
- **pow is the exception.** Node 22's `Math.pow`/`**` matches neither fdlibm
  nor glibc (about 3 % of random arguments differ by one ulp from the fdlibm
  port in det-math, about 15 % from glibc), and JavaScriptCore computes
  integer powers by repeated multiplication. The 7 logs still different under
  JavaScriptCore with det-math are all in modes with non-square powers
  (`src/sluff.js` `size ** 3` in pushBySnow for Fjellside/Frikjøring/Tur/
  Fjordrush, `src/rush/course.js` `** 8`, …). With det pow as well, Node,
  Bun and Chrome agree on all 32 logs bit for bit, but 5 logs then differ
  from today's pins.
- det-math is built from exact operations only; a pinned hash of 49 152
  results (`test/det-math.test.mjs`) is identical in Node 22, Bun 1.4.4 and
  Chrome 158. Accuracy against Math.* is within 1 ulp for every function.
- Cost: replaying all 32 golden logs took 5.2 s with native Math and 10.2 s
  with det-math installed (Node 22, best of 3). Per call the functions cost
  roughly 1–2.5× native in a crude micro-benchmark; terrain sampling (many
  sin/cos per height query) dominates.

## What switching the live physics would involve

Not done: it is a physics-version change. Steps:

1. **Route simulation maths through one module.** Add `src/core/math.js`
   exporting the det-math functions plus exact helpers, and replace
   `Math.sin`/`const { sin } = Math` in every module the audit lists (not
   rendering code). Do not patch the global `Math` in the browser: rendering
   uses it heavily and det-math is slower. On the server a global install
   before importing the simulations is acceptable.
2. **Replace `**`.** Rewrite `x ** 2` as `x * x` (bit-identical everywhere,
   no version change). Every other power in simulation code becomes
   `pow(x, n)` from the module. This is the step that changes results.
3. **three.js in the ragdoll.** `src/rig.js` posing and `fallMeter`'s
   `Quaternion.angleTo` call Math inside three.js. Either compute those few
   rotations with det-math directly (preferred: Euler → quaternion and
   `2 * acos(|dot|)` are a few lines) or install det-math globally around
   the score replay on the server and the live fall on the client.
4. **Bump physics versions and keep the old path for old data.** Stored
   input logs must replay with the maths they were recorded with:
   - Tur: new `TOUR_VERSION` in `src/wild.js` (new board `tur6`);
   - Krasj: a new course id in `courses.mjs` (`krasj3`, as `krasj` → `krasj2`
     was done with `src/krasj/legacy/physics.js`);
   - Fjordrush time trial: `trialVersion` in `src/rush/sector.js`; rooms
     restart fresh, but clients and server must update together;
   - Fjellside, Hoppbakke, Frikjøring, Triksparken, Vannsklie and the fall
     board have no version field: add one to the submitted run (default =
     current maths) or start a new season (`LOMMEHOPP_SEASON`) so old and
     new boards are not mixed. Personal bests, ghosts (`jump-ghost.js`,
     `fjell-rivals.js`) and shared replay links recorded before the switch
     need the old maths or must be retired.
5. **Re-pin** `node test/golden/record.mjs --repin` and commit the new
   `engine.json`; the fingerprint becomes engine-independent, so run
   `node --test test/golden-engines.browser.mjs` with Firefox and WebKit
   installed and expect 32/32 everywhere.

Variant with no score changes: steps 1 and 3 alone (det-math for every
function except pow) leave all 32 golden logs unchanged under Node 22 and
remove most of the cross-engine drift (JavaScriptCore 7/32 → 25/32). The
remaining risk then sits only in the non-square powers.

## Observed on GitHub Actions and a Mac (21 December 2026)

The first CI run of the cross-engine check found one golden log where the engines disagree beyond
the low bits. With native Math, Chrome 159 (the runner's Chromium 159.0.8154.58 and desktop Chrome
159.0.8154.108 on macOS) replays `tur/tur-crash-ragdoll` to the same crash, time (9324 ms) and
points (1198), but the ragdoll then settles after 302 steps at 250 degrees where Node 22 gives 314
steps at 249 degrees. The fall total is 217 in both. The server recomputes the fall itself
(`replayFall` in server.mjs), so the board stores Node's values; a player can see a rotation on the
result screen that differs by a degree from the board, and in an unlucky case the total could
differ by a point. WebKit 27.2 matched every score in all 32 logs, and with det-math all 32 state
hashes equal Node's.

Until the physics switches to det-math, `test/golden-engines.browser.mjs` is quarantined in
test/browser-suite.mjs with this reason. The golden pins were made on Node 22.23.5; on Node 24 and
26 the Math fingerprint differs, so `test/golden.test.mjs` compares scores, times and outcomes only
there (all 32 equal). Re-pin on the CI Node version with `node test/golden/record.mjs --repin`.
