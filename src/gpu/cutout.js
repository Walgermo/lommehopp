/**
 * One cut-out path for every alpha-tested material (needles, hedges, cards).
 *
 * The material keeps its `alphaTest`, so three's shadow pass (which copies
 * `alphaTest` and the map alpha into its override material) still cuts the
 * caster at the same threshold. Only the colour pass changes:
 *
 * - While `cutoutCoverage` is 1 (set by a pipeline around a draw into a
 *   multisampled target, see `withCutoutCoverage`), the alpha is rescaled by
 *   its own screen derivative so the edge is one pixel wide wherever the
 *   texture is minified, then handed to the hardware as alpha-to-coverage.
 *   Mip levels average alpha towards the threshold, so the alpha is first
 *   scaled up with the level (distant shoots keep their coverage).
 * - Otherwise it is the classic test, bit for bit: discard at or below the
 *   threshold, opaque alpha above it.
 *
 * `alphaToCoverage` is switched on only for the duration of an opted-in draw
 * (`withCutoutCoverage`). Other multisampled targets (compact-lens, which
 * keeps its focus mask in the colour alpha; the canvas MSAA of ytelse) and
 * single-sample targets, mirrors and shadow passes keep the classic test
 * with the hardware coverage path off, exactly as before.
 *
 * The written colour alpha at a coverage edge is the sharpened alpha, not 1.
 * Composites that read scene alpha as sky coverage should use the view-Z
 * coverage as a floor (see `coveredAlpha`), or a 50 % edge would let the sky
 * through twice.
 */
import * as T from 'three/webgpu'
import { diffuseColor, dFdx, dFdy, float, log2, materialAlphaTest, max, select, uniform, uv } from 'three/tsl'

const CUTOUT = Symbol('lommehoppCutout')
const materials = new Set()

/** 1 while the current draw targets a multisampled colour buffer that opted in. */
export const cutoutCoverage = uniform(0).setName('cutoutCoverage')

/**
 * Which edge a draw gets. Pure so node tests can pin the policy.
 *
 * @param {{ enabled?: boolean, samples?: number }} options
 * @returns {'coverage' | 'test'}
 */
export function cutoutMode({ enabled = false, samples = 0 } = {}) {
  return enabled && samples > 1 ? 'coverage' : 'test'
}

/**
 * Run `draw` with coverage cut-outs when `mode` is 'coverage'.
 *
 * @template R
 * @param {'coverage' | 'test'} mode
 * @param {() => R} draw
 * @returns {R}
 */
export function withCutoutCoverage(mode, draw) {
  const previous = cutoutCoverage.value
  const on = mode === 'coverage'
  cutoutCoverage.value = on ? 1 : 0
  // Both backends read this per draw (WebGL state, WebGPU pipeline key).
  for (const material of materials) material.alphaToCoverage = on
  try {
    return draw()
  } finally {
    cutoutCoverage.value = previous
    for (const material of materials) material.alphaToCoverage = previous > 0.5
  }
}

/**
 * Switch coverage cut-outs on or off for the draws that follow (for scopes
 * that follow a render target, see `withTargetScope` in view-z-mrt.js).
 * Returns the previous state.
 *
 * @param {boolean} on
 */
export function setCutoutCoverage(on) {
  const previous = cutoutCoverage.value > 0.5
  cutoutCoverage.value = on ? 1 : 0
  for (const material of materials) material.alphaToCoverage = on
  return previous
}

/**
 * Sharpened coverage alpha (Golus, "Anti-aliased Alpha Test"): the
 * threshold crossing becomes a one-pixel ramp, and the alpha of a mip level
 * is scaled up to keep the coverage of the full-resolution texture.
 *
 * @param {import('three/tsl').ShaderNodeObject} alpha
 * @param {import('three/tsl').ShaderNodeObject | number} threshold
 * @param {{ size?: number, mipScale?: number, coord?: import('three/tsl').ShaderNodeObject }} [options]
 */
export function coverageAlpha(alpha, threshold, { size = 0, mipScale = 0.25, coord = uv() } = {}) {
  let a = alpha
  if (size > 0 && mipScale > 0) {
    const texel = coord.mul(size)
    const footprint = max(dFdx(texel).dot(dFdx(texel)), dFdy(texel).dot(dFdy(texel)))
    const level = max(0, log2(max(footprint, 1e-8)).mul(0.5))
    a = a.mul(level.mul(mipScale).add(1))
  }
  const width = max(dFdx(a).abs().add(dFdy(a).abs()), 1e-4)
  return a.sub(threshold).div(width).add(0.5).clamp(0, 1)
}

/** Whether `cutout()` already owns this material. */
export function isCutout(material) {
  return Boolean(material?.[CUTOUT])
}

/**
 * Give an alpha-tested NodeMaterial the shared cut-out edge. Idempotent.
 *
 * @param {T.NodeMaterial} material with `alphaTest > 0`
 * @param {{ mipScale?: number }} [options]
 */
export function cutout(material, { mipScale = 0.25 } = {}) {
  if (!material?.isNodeMaterial) throw new TypeError('cutout() needs a NodeMaterial')
  if (material[CUTOUT]) return material
  if (!(material.alphaTest > 0)) throw new RangeError('cutout() needs alphaTest > 0')
  const base = material.setupDiffuseColor
  material[CUTOUT] = { mipScale }
  materials.add(material)
  material.addEventListener('dispose', () => materials.delete(material))
  material.setupDiffuseColor = function cutoutDiffuseColor(builder) {
    // Run three's colour/opacity setup without its own alpha test, then
    // apply ours. `_alphaTest` bypasses the setter, so the version and the
    // shadow pass's copy of `alphaTest` are untouched.
    // alphaToCoverage marks the material non-opaque for the duration, so
    // three leaves the alpha alone instead of forcing it to 1.
    const threshold = this._alphaTest
    const coverage = this.alphaToCoverage
    this._alphaTest = 0
    this.alphaToCoverage = true
    try {
      base.call(this, builder)
    } finally {
      this._alphaTest = threshold
      this.alphaToCoverage = coverage
    }
    // Restored before materialAlphaTest is read as a uniform below.
    const size = this.map?.image?.width ?? 0
    const alpha = diffuseColor.a.toVar('cutoutAlpha')
    const covering = cutoutCoverage.greaterThan(0.5)
    const sharp = coverageAlpha(alpha, materialAlphaTest, { size, mipScale: this[CUTOUT].mipScale })
    select(covering, sharp.lessThanEqual(0), alpha.lessThanEqual(materialAlphaTest)).discard()
    diffuseColor.a.assign(select(covering, sharp, float(1)))
  }
  const key = material.customProgramCacheKey
  material.customProgramCacheKey = function () {
    return key.call(this) + '|cutout'
  }
  return material
}

/**
 * Colour coverage for a composite over a separately captured sky: the larger
 * of the scene alpha and the view-Z coverage of opaque owners (`viewZ.w`).
 */
export function coveredAlpha(sceneAlpha, viewZCoverage) {
  return max(sceneAlpha, viewZCoverage)
}
