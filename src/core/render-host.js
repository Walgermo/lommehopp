// The renderer half of the mode shell (src/core/shell.js): one place that
// creates the renderer for every mode and attaches the shared GPU policies.
//
// - renderer creation, backend choice and device-loss watch: src/gpu/renderer.js
// - ?gpuStamp=1 timestamps: src/gpu/pass-timing.js (no-op without the flag)
// - adaptive resolution from the frame rate: src/gpu/frame-budget.js
// - drawing-buffer size, DPR and aspect: src/gpu/view-policy.js
// - shadow-map refresh policy: src/gpu/shadow-policy.js
// - pipeline prewarm behind the loading state: src/gpu/prewarm.js (?prewarm=0 skips)
//
// Views keep what is genuinely theirs: scene, camera, lens and draw. A view
// with its own size policy (the alpine scene, Fjordrush split screen, the
// Skistua panel) skips `viewport()` and reads `budget.scale` itself.

import { createGameRenderer } from '../gpu/renderer.js'
import { attachGpuTimestamps } from '../gpu/pass-timing.js'
import { frameBudget } from '../gpu/frame-budget.js'
import { compactViewport, nativeRequested } from '../gpu/view-policy.js'
import { prewarm } from '../gpu/prewarm.js'
import { shadowPolicy } from '../gpu/shadow-policy.js'

/**
 * @typedef {object} RenderHostOptions
 * @property {number} [tier=1] Quality tier index (ytelse, kvalitet, ultra).
 * @property {boolean} [mobile=false] Compact view (phone budgets).
 * @property {false | Parameters<typeof frameBudget>[0]} [budget] Adaptive-resolution
 *   options (merged over `{ mobile, tier }`), or false for none. Default `{ maxGap: 0.25 }`.
 * @property {boolean} [antialias]
 * @property {boolean} [alpha]
 * @property {string} [powerPreference]
 * @property {boolean} [forceWebGL]
 * @property {boolean} [viewZ]
 */

/**
 * @typedef {object} FrameOptions
 * @property {boolean} [locked] Pin full resolution (stills, replays, film links).
 * @property {boolean} [idle] A deliberately throttled frame (menus): not a GPU measure.
 * @property {boolean} [native=true] Let `?opplosning=native` on ultra pin full resolution.
 */

/**
 * @param {HTMLCanvasElement} canvas
 * @param {RenderHostOptions} [options]
 */
export async function createRenderHost(canvas, options = {}) {
  const { tier = 1, mobile = false, budget: budgetOptions = { maxGap: 0.25 }, ...rendererOptions } = options
  const created = await createGameRenderer(canvas, rendererOptions)
  const { renderer } = created
  attachGpuTimestamps(renderer)
  const budget = budgetOptions ? frameBudget({ mobile, tier, ...budgetOptions }) : null
  // Explicit full-resolution captures on ultra (view-policy.js).
  const native = nativeRequested && !mobile && tier === 2
  /** @type {ReturnType<typeof compactViewport> | null} */
  let viewport = null
  const host = {
    renderer,
    backend: created.backend,
    tier,
    mobile,
    native,
    budget,
    /**
     * The shared shadow-map refresh policy for a scene.
     * @param {import('three').Scene} scene
     * @param {Parameters<typeof shadowPolicy>[1]} [policy]
     */
    shadows(scene, policy) {
      return shadowPolicy(scene, { tier: () => tier, ...policy })
    },
    /**
     * The compact viewport (atomic resize, DPR tracking, frame-budget scale).
     * @param {import('three').PerspectiveCamera} camera
     * @param {Partial<Parameters<typeof compactViewport>[2]>} [policy]
     */
    viewport(camera, policy) {
      viewport = compactViewport(renderer, camera, { tier, mobile, frame: budget, ...policy })
      return viewport
    },
    /**
     * Once per drawn frame, before rendering: feed the frame budget (per
     * phase, so a menu never counts as a slow game frame) and resize the
     * drawing buffer if the window, DPR or scale changed. Returns true when
     * the budget changed the scale.
     * @param {string} phase
     * @param {FrameOptions} [frame]
     */
    frame(phase, { locked = false, idle = false, native: nativeLock = true } = {}) {
      let changed = false
      if (budget) {
        budget.phase(phase)
        changed = budget.tick(undefined, { locked: (native && nativeLock) || locked, idle })
      }
      viewport?.update()
      return changed
    },
    /**
     * Build pipelines by drawing each state behind the loading label.
     * @param {import('three').Object3D[]} scenes
     * @param {Array<() => void>} draws
     * @param {object} [extra]
     */
    prewarm(scenes, draws, extra) {
      if (new URLSearchParams(globalThis.location?.search).get('prewarm') === '0')
        return Promise.resolve(null)
      return prewarm(renderer, { scenes, draws, ...extra })
    },
    dispose() {
      renderer.dispose()
    },
  }
  return host
}

/** @typedef {Awaited<ReturnType<typeof createRenderHost>>} RenderHost */
