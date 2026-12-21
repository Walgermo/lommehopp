// Declarative list of the visual regression scenes (tools/visual.mjs, docs/testing.md).
// Each page is loaded once with a fixed clock, seeded Math.random, fixed weather and
// graphics tier on the WebGL backend; then each named debug scene (window.__GAME__.setScene,
// `?debug=1`) is drawn with the clock paused and captured at 640×360.
//   path:   page and query (debug, renderer, weather and tier are appended)
//   scenes: names from __GAME__.scenes; null captures the page as loaded
//   hold:   pause the draw loop before setScene (modes whose setScene draws a frame)
//   settle: fake-clock milliseconds to run after setScene (modes that draw in their loop)
//   hash:   appended after the query, e.g. #fortsett skips the welcome screen
//   enter:  selectors to click through a start screen first
//   wait:   page function (or expression, where the page's CSP allows) to wait for
//           (real time) before the clock is paused
//   tolerance: per-page override of tools/visual-diff.mjs defaults, with the reason
//   mask:   scene name → [[x, y, width, height]] rectangles left out of the comparison, with the reason

/** @typedef {{ pixel?: number, share?: number, window?: number, block?: number }} Tolerance */
/** @typedef {{ mode: string, path: string, hash?: string, scenes: (string | null)[], hold?: boolean, settle?: number, enter?: string[], wait?: string | (() => unknown), timeout?: number, tolerance?: Tolerance, mask?: Record<string, number[][]> }} VisualPage */

/** @type {VisualPage[]} */
export const pages = [
  {
    mode: 'fjellside',
    path: '/?',
    scenes: ['ready', 'active-play', 'finish', 'crash'],
    hold: true,
    enter: ['#welcome', '[data-preview=fjellside]'],
  },
  {
    mode: 'hoppbakke',
    path: '/?hopp&',
    hash: '#fortsett',
    scenes: ['active-play', 'air'],
    hold: true,
    // On GitHub's runner the yellow track line along the hill came out bright in one run and
    // faint in the next (0.19% and 0.59% of pixels, block mean up to 85.5), identical across
    // runs locally. Source not found yet; only large changes are caught here until it is.
    tolerance: { share: 0.008, block: 128 },
  },
  { mode: 'frikjoring', path: '/?fri=123456&', hash: '#fortsett', scenes: ['touchdown'], hold: true },
  { mode: 'triksparken', path: '/triksparken.html?', scenes: ['approach', 'lip', 'air'], hold: true },
  {
    mode: 'vannsklie',
    path: '/vannsklie.html?',
    scenes: ['approach', 'skim', 'shore'],
    hold: true,
    settle: 50,
    // The debug scenes redraw the water every 8 ticks: over 3 minutes per screenshot on a hosted runner.
    timeout: 600e3,
  },
  { mode: 'krasj', path: '/krasj.html?', scenes: ['ready', 'bridge', 'cafe'], hold: true },
  {
    mode: 'hytta',
    path: '/hytta.html?',
    scenes: ['crest', 'lip', 'impact'],
    hold: true,
    // Glows behind the windows vary run to run (up to 0.44% of pixels, block mean 90, over
    // three runs; source not found). Only large changes are caught here until that is fixed.
    tolerance: { share: 0.008, block: 128 },
    // The TV in the far corner plays a video in real media time: a different frame every run
    // (1.56% of the picture on GitHub's runner).
    mask: { 'hytta-impact': [[60, 10, 150, 90]] },
  },
  {
    mode: 'skistua',
    path: '/?',
    // As opened, then the turntable held at named angles (the bench's own
    // __GAME__ adapter, installed while the dialog is open: src/skistua/app.js).
    scenes: [null, 'front', 'close'],
    hold: true,
    enter: ['#welcome', '#pickerBuilder'],
    // A function, not a string: the page's CSP forbids evaluating strings.
    wait: () => window.__GAME__?.mode === 'skistua' && window.__GAME__.ready,
    settle: 500,
  },
  // The lobby as loaded, then the solo time trial at the countdown and in the race.
  { mode: 'fjordrush', path: '/fjordrush.html?', scenes: [null, 'countdown', 'race'], hold: true },
]

/** Modes without a deterministic debug entry point (documented in docs/testing.md). */
export const uncovered = {}
