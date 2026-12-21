/**
 * Curated Three.js addon entry points adopted (or staged) for Lommehopp (r188).
 * Import from here so lighting workers share one versioned surface.
 *
 * Official SSRNode / GTAO / TRAA / Bloom are available but not yet the default
 * pond/main film path — see docs/three-r187-adoption.md. GTAO and TRAA need a
 * sampled DepthTexture (Metal LOM-29); src/gpu/screen-ao.js is the AO used
 * instead. Cascaded sun shadows come from CSMShadowNode (src/gpu/sun-shadow.js).
 */
export { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js'

export { ssr, default as SSRNode } from 'three/addons/tsl/display/SSRNode.js'
export { ssgi, default as SSGINode } from 'three/addons/tsl/display/SSGINode.js'
/** Official name is `ao`; re-export as `gtao` for discoverability. */
export { ao, ao as gtao, default as GTAONode } from 'three/addons/tsl/display/GTAONode.js'
export { traa, default as TRAANode } from 'three/addons/tsl/display/TRAANode.js'
export { bloom, default as BloomNode } from 'three/addons/tsl/display/BloomNode.js'
export { lensDirt } from 'three/addons/tsl/display/lensDirt.js'
export {
  ENV_RAY_LENGTH,
  getSpecularDominantFactor,
  ggxReflectionSample,
} from 'three/addons/tsl/utils/SpecularHelpers.js'
