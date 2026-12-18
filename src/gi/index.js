export { giEnabled, resolveGraphicsTier } from './enabled.js'
export { GI_CAPTURE_BOOKMARKS, GI_CAPTURE_PRESETS, GI_CAPTURE_TIER, giCapturePlan } from './capture-bookmarks.js'
export { accumulateSh, clampShNonNegativeL0, createSh, evaluateSh, SH_FLOATS } from './sh.js'
export { diffusePatchWeight, hemisphereLight } from './diffuse-patch.js'
export { bakeIrradianceProbes, pointInAabb, sampleProbeIrradiance, signedDistanceAabb } from './bake-probes.js'
/** Diffuse residual after Schlick F0≈0.04 (shader-skills shadePBR); apply module lives separately (needs three). */
export const DIELECTRIC_DIFFUSE_RESIDUAL = 0.96

/** Linearise a 0xRRGGBB sky preset channel roughly into artist-unit radiance. */
export function hexToRadiance(hex, scale = 1) {
  const r = ((hex >> 16) & 255) / 255
  const g = ((hex >> 8) & 255) / 255
  const b = (hex & 255) / 255
  // Mild inverse-sRGB so wood/snow bleed stays in linear space.
  const lin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4))
  return [lin(r) * scale, lin(g) * scale, lin(b) * scale]
}
