// The one place that says which browser checks the suite runs, locally (npm run verify) and
// in the manually started GitHub job. tools/browser-suite.mjs reads it.
// Every test/*.browser.mjs and tools/check-*.mjs (plus tools/playtest-ready.mjs) must
// appear exactly once: in `suite` (the shard splits the GitHub job) or in `quarantine` (with
// the reason it cannot run there yet). test/browser-suite.test.mjs enforces that, so a new
// check is never silently left out. Times in the comments are local runs on headless
// Chrome + SwiftShader under heavy shared load (docs/testing.md has the full table).
import { readdir } from 'node:fs/promises'

// skip: a --test-skip-pattern for subtests that cannot run on the runner. Most browser
// tests run a `webgpu` and a `webgl` subtest; without a GPU only the WebGL half is meaningful
// (the WebGPU halves assert a native adapter, which SwiftShader-only runners do not have).
/** @typedef {{ file: string, shard: number, skip?: string, env?: Record<string, string>, timeout?: number }} BrowserCheck */
export const WEBGPU = '/^webgpu$/'

export const shards = 2

/** @type {BrowserCheck[]} */
export const suite = [
  { file: 'tools/check-campaign.mjs', shard: 2 },
  { file: 'test/fjell-rivals.browser.mjs', shard: 2 },
  { file: 'test/rush-finish.browser.mjs', shard: 1, skip: WEBGPU }, // 133 s
  { file: 'test/pause-menu.browser.mjs', shard: 1 }, // 108 s
  { file: 'test/toy-reflection.browser.mjs', shard: 1, skip: WEBGPU }, // 31 s
  { file: 'test/krasj-rivals.browser.mjs', shard: 1, skip: WEBGPU }, // 27 s
  { file: 'test/park-print.browser.mjs', shard: 1, skip: WEBGPU }, // 18 s
  { file: 'test/sky-fog-whiteout.browser.mjs', shard: 1, skip: WEBGPU }, // 15 s
  { file: 'test/krasj-bridge.browser.mjs', shard: 1 },
  { file: 'test/krasj-cinematic.browser.mjs', shard: 1, skip: WEBGPU }, // 15 s
  { file: 'test/rush-terrain.browser.mjs', shard: 1, skip: WEBGPU }, // 9 s
  { file: 'test/freeride-follow.browser.mjs', shard: 1 }, // 8 s
  { file: 'test/terrain-light.browser.mjs', shard: 1, skip: WEBGPU }, // 8 s
  { file: 'test/terrain-stream.browser.mjs', shard: 1 },
  { file: 'test/pond-wake.browser.mjs', shard: 1, skip: WEBGPU }, // 8 s
  { file: 'test/rush-particles.browser.mjs', shard: 1, skip: WEBGPU }, // 8 s
  { file: 'test/park-piste.browser.mjs', shard: 1, skip: WEBGPU }, // 7 s
  { file: 'test/renderer-recovery.browser.mjs', shard: 1 }, // 6 s
  { file: 'test/screen-ao-context.browser.mjs', shard: 1 }, // 3 s
  { file: 'test/traced-light-context.browser.mjs', shard: 1 }, // 3 s
  { file: 'test/touch-controls.browser.mjs', shard: 2, skip: '/^hytta$/' }, // 93 s
  { file: 'test/forest.browser.mjs', shard: 2, skip: WEBGPU }, // 6 s
  { file: 'test/forest-continuity.browser.mjs', shard: 2 },
  { file: 'test/hytta-firs.browser.mjs', shard: 2 },
  { file: 'test/snowfall.browser.mjs', shard: 2, skip: WEBGPU }, // 6 s
  { file: 'test/water-prewarm.browser.mjs', shard: 2, skip: WEBGPU }, // 40 s
  { file: 'test/water-mirror.browser.mjs', shard: 2, skip: WEBGPU }, // 6 s
  { file: 'test/lens-coverage.browser.mjs', shard: 2, skip: WEBGPU }, // 5 s
  { file: 'test/pond-spray.browser.mjs', shard: 2, skip: WEBGPU }, // 4 s
  { file: 'test/screen-reflection.browser.mjs', shard: 2, skip: WEBGPU }, // 4 s
  { file: 'test/krasj-hrc.browser.mjs', shard: 2, skip: WEBGPU }, // 4 s
  { file: 'test/rush-sound.browser.mjs', shard: 2 }, // 4 s
  { file: 'test/caldera.browser.mjs', shard: 2 }, // 3 s
  { file: 'test/rush-snow-light.browser.mjs', shard: 2 }, // 3 s
  { file: 'test/rock-sound.browser.mjs', shard: 2 }, // 3 s
  { file: 'test/campaign-sound.browser.mjs', shard: 2 }, // 1 s
  { file: 'test/krasj-sightline.browser.mjs', shard: 2, skip: WEBGPU }, // 2 s
  { file: 'test/gamepad.browser.mjs', shard: 2, timeout: 15 * 60e3 }, // loads two modes; slow on SwiftShader
]

const slow =
  'times out on SwiftShader (no GPU): the page or step it waits for takes longer than its hard-coded timeout'
/** @type {Record<string, string>} */
export const quarantine = {
  'test/golden-engines.browser.mjs':
    'Real divergence, not a harness problem: with native Math, Chrome 159 settles the tur-crash-ragdoll fall in 302 steps at 250 degrees where Node gives 314 steps at 249 degrees (fall total 217 in both; reproduced on a Mac). Stays out of the suite until the physics switches to src/core/det-math.js (docs/DETERMINISM.md); run it by hand to track the gap',
  'tools/check-workshop.mjs':
    "click('#welcome') times out after 12 s with 'element is not visible' on GitHub's runner; passes locally only at low load",
  'tools/check-language.mjs':
    "click('#welcome') times out after 15 s with 'element is not visible' on GitHub's runner; passes locally only at low load",
  'test/pond-events.browser.mjs':
    "WebGL half waits 30 s for '#results[open]'; GitHub's runner needed over 50 s (first CI run of PR 80)",
  'tools/playtest-ready.mjs':
    "Waits 45 s for the game to report ready; GitHub's runner needed 72 s on SwiftShader (first CI run of PR 80)",
  'tools/check-park-audio.mjs':
    "Flaky on GitHub's runner: waits 30 s for '#drop:enabled' and took 31 s in one of two runs (first CI run of PR 80)",
  'tools/check-compiles.mjs':
    'Measurement tool (5.5 min on SwiftShader): counts shader compiles after loading per mode. Run before a release; too slow for the suite.',
  'test/hytta.browser.mjs':
    'WebGL entry test passes, but "Metal Max" waits 120 s for a benchmark result and "Extreme" finds no red rider pixels at the chimney exit on SwiftShader (240-394 s)',
  'test/hytta-mobile.browser.mjs': 'WebGL phone run ' + slow + ' (30 s for the touch course)',
  'test/park-coach.browser.mjs': 'WebGL run ' + slow + ' (#results never opens within 30 s)',
  'tools/check-krasj-room.mjs': 'asserts the WebGPU backend; there is no WebGPU adapter on the runner',
  'tools/check-mobile.mjs': slow + ' (3.9 fps under touch emulation; held-control locator after 15 s)',
  'tools/check-modes.mjs': slow + ' (#menuButton / #loading within 15 s)',
  'tools/check-music.mjs': slow + ' (#welcome within 7 s)',
  'tools/check-park.mjs':
    'flaky: holds keys for real-time 140 ms windows, so on slow SwiftShader frames the third trick differs (backwards [false, true, false] vs [false, true, true]); passed 1 of 2 runs',
  'tools/check-pond.mjs':
    slow + ' (mode picker within 20 s; on a rerun, the /api/scores?sport=pond response within 20 s)',
  'tools/check-profile.mjs':
    'fails on main: first run timed out on #welcome; the rerun failed its own layout assertion (#pickerProfile span overflows its button)',
  'tools/check-recovery.mjs':
    "fails on main: #welcome is visible but never passes Playwright's visible/enabled/stable check within its 9 s timeout",
  'tools/check-rendering.mjs':
    'over 8 minutes: renders every mode on both backends; WebGPU half needs a GPU (RENDERER=webgl runs it locally)',
  'tools/check-review.mjs':
    "fails on main: #welcome is visible but never passes Playwright's visible/enabled/stable check within 30 s",
  'tools/check-rush-profile.mjs': slow + ' (#nick stays disabled for 12 s)',
  'tools/check-seo.mjs':
    'fails on main, deterministically: the sitemap gained /krasj.html (#50) and index.html and krasj.html have no robots meta; needs an owner decision',
  'tools/check-start.mjs':
    'fails on main, deterministically: its AudioNode.connect hook never sees a connection to the destination, so window.level is undefined (audio graph changed)',
}

/** Every browser check file in the repository, relative to the root. */
export async function allChecks() {
  const tests = (await readdir(new URL('.', import.meta.url)))
    .filter((f) => f.endsWith('.browser.mjs'))
    .map((f) => 'test/' + f)
  const tools = (await readdir(new URL('../tools/', import.meta.url)))
    .filter((f) => /^(check-.*|playtest-ready)\.mjs$/.test(f))
    .map((f) => 'tools/' + f)
  return [...tests.sort(), ...tools.sort()]
}
