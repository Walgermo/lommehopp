import { tiers } from '../graphics.js'

/**
 * Shared view / quality policy for Lommehopp.
 *
 * Modes keep their own budgets (alpine vs compact, rush URL vs storage).
 * A later resolution or default-tier change should land here, not in each
 * `view.js` / `scene.js` boot path.
 */

export const ALPINE_PIXEL = Object.freeze({
  ratio(tier, mobile) {
    return [1, mobile ? 1.55 : 1.65, 2][tier] || 1
  },
  ceiling(tier, mobile) {
    return (mobile ? [740000, 1200000, 1800000] : [1600000, 3100000, 5600000])[tier] || 3100000
  },
})

export const COMPACT_PIXEL = Object.freeze({
  ratio(tier) {
    return [1, 1.65, 2][tier]
  },
  ceiling(mobile) {
    return mobile ? 1400000 : 3400000
  },
})

/**
 * @param {object} opts
 * @param {boolean} opts.coarse `matchMedia('(pointer: coarse)')`
 * @param {number} opts.width
 * @param {number} [opts.height]
 * @param {number} [opts.maxWidth=760]
 * @param {number} [opts.minSide=0] Solo also treats a short side as compact.
 */
export function isCompactView({ coarse, width, height = width, maxWidth = 760, minSide = 0 }) {
  if (coarse) return true
  if (minSide > 0 && Math.min(width, height) < minSide) return true
  return width < maxWidth
}

export function defaultQualityName(mobile, cores) {
  return mobile || cores <= 4 ? 'ytelse' : 'kvalitet'
}

/**
 * Pond / park: URL or storage, else ytelse on compact views.
 * These modes do not consult `hardwareConcurrency`.
 */
export function compactTierIndex({ requested, stored, mobile }) {
  const index = tiers.indexOf(requested || stored)
  return index < 0 ? (mobile ? 0 : 1) : index
}

/**
 * Fjordrush: URL `grafikk`, then storage, then the same core fallback as solo.
 */
export function rushTierIndex({ requested, stored, mobile, cores }) {
  const fromUrl = tiers.indexOf(requested)
  if (fromUrl >= 0) return fromUrl
  const index = tiers.indexOf(stored)
  return index >= 0 ? index : mobile || cores <= 4 ? 0 : 1
}

export function pixelRatio({ dpr, width, height, ratioCap, ceiling, scale = 1 }) {
  return Math.min(dpr, ratioCap, Math.sqrt(ceiling / (width * height))) * scale
}

export function alpinePixelRatio({ dpr, width, height, tier, mobile, scale = 1 }) {
  return pixelRatio({
    dpr,
    width,
    height,
    ratioCap: ALPINE_PIXEL.ratio(tier, mobile),
    ceiling: ALPINE_PIXEL.ceiling(tier, mobile),
    scale,
  })
}

export function compactPixelRatio({ dpr, width, height, tier, mobile }) {
  return pixelRatio({
    dpr,
    width,
    height,
    ratioCap: COMPACT_PIXEL.ratio(tier),
    ceiling: COMPACT_PIXEL.ceiling(mobile),
  })
}

// Resize a compact scene atomically. Setting DPR then size separately
// allocates an intermediate canvas at the old aspect during rotation.
// Track DPR even when a browser moves between displays without a resize.
export function compactViewport(renderer, camera, { tier, mobile, metal = false, budget = null }) {
  let density, previousBudget
  const viewport = {
    width: 0,
    height: 0,
    update(width = innerWidth, height = innerHeight, dpr = devicePixelRatio) {
      if (width <= 0 || height <= 0) return
      if (
        width === viewport.width &&
        height === viewport.height &&
        dpr === density &&
        previousBudget === budget?.current
      )
        return
      const ratio = budget
        ? budget.ratio(width, height, dpr)
        : metal
          ? pixelRatio({ dpr, width, height, ratioCap: 2, ceiling: 6000000 })
          : compactPixelRatio({ dpr, width, height, tier, mobile })
      renderer.setDrawingBufferSize(width, height, ratio)
      camera.aspect = width / height
      viewport.width = width
      viewport.height = height
      density = dpr
      previousBudget = budget?.current
    },
  }
  return viewport
}
