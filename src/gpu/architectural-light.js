/**
 * Architectural lighting helpers for Lommehopp (LOM-15).
 *
 * Grounded in shader-skills volume/atmosphere transport and glsl-studies
 * architectural sun-shaft LightRig (warm key + cool sky fill + solar penumbra).
 * Keeps bake (LOM-14) and dynamic (LOM-16) contributions from double-counting.
 */

/** Mean solar angular diameter ≈ 0.535° (radians). */
export const SOLAR_ANGULAR_DIAMETER = 0.00934

/**
 * Couples volumetric shaft / dust in-scatter to the directional sun used on
 * surfaces. Historical artistic match in lens.js (was hard-coded 0.24).
 */
export const VOLUME_SURFACE_SUN_SCALE = 0.24

/**
 * Dynamic surface lights own direct sun + local lamps.
 * Baked GI (LOM-14) owns static multi-bounce diffuse only.
 * Hemisphere fill is a temporary diffuse proxy until probes land — scale it
 * down when a bake contribution is active so energy is not counted twice.
 */
export const LIGHT_BUDGET = Object.freeze({
  dynamicDirect: 1,
  /** Hemispheric fill when no bake samples the receiver. */
  dynamicHemiProxy: 1,
  /** Multiply hemi intensity when LOM-14 probes contribute diffuse. */
  hemiWithBake: 0.35,
  /** Reserved for LOM-16 movers / caustics — not added into bake albedo. */
  dynamicIndirect: 1,
  /** Pool / water bounce onto architecture (analytic, dynamic). */
  waterBounce: 1,
})

/**
 * Soft-shadow radius in shadow-map texels from solar angular diameter.
 * Penumbra width ≈ occluderDistance * tan(θ); convert via ortho frustum width.
 *
 * @param {object} opts
 * @param {number} opts.frustumWidth World units across the ortho shadow camera.
 * @param {number} opts.mapSize Shadow map resolution (edge length).
 * @param {number} [opts.occluderDistance=12] Typical occluder→receiver gap.
 * @param {number} [opts.angularDiameter=SOLAR_ANGULAR_DIAMETER]
 * @param {number} [opts.tierSoftness=1] Quality softener (ytelse &lt; kvalitet &lt; ultra).
 * @param {number} [opts.minRadius=1.05]
 * @param {number} [opts.maxRadius=4.2]
 */
export function solarPenumbraRadius({
  frustumWidth,
  mapSize,
  occluderDistance = 12,
  angularDiameter = SOLAR_ANGULAR_DIAMETER,
  tierSoftness = 1,
  minRadius = 1.05,
  maxRadius = 4.2,
}) {
  const width = Math.max(1e-6, frustumWidth)
  const size = Math.max(1, mapSize)
  const texelWorld = width / size
  const penumbraWorld = Math.max(0, occluderDistance) * Math.tan(angularDiameter)
  const radius = (penumbraWorld / texelWorld) * tierSoftness
  return Math.min(maxRadius, Math.max(minRadius, radius))
}

/** Tier softness multipliers matching prior artistic blur growth without inventing res cuts. */
export const TIER_PENUMBRA_SOFTNESS = Object.freeze([0.85, 1.15, 1.55])

/**
 * Apply physically motivated penumbra to a DirectionalLight shadow.
 * Leaves bias / mapSize / frustum ownership to the caller.
 *
 * @param {import('three').DirectionalLight} light
 * @param {object} [opts]
 * @param {number} [opts.tier=1]
 * @param {number} [opts.occluderDistance]
 */
export function applySolarPenumbra(light, opts = {}) {
  const cam = light.shadow.camera
  const frustumWidth = Math.abs((cam.right ?? 25) - (cam.left ?? -25))
  const tier = opts.tier ?? 1
  light.shadow.radius = solarPenumbraRadius({
    frustumWidth,
    mapSize: light.shadow.mapSize.x,
    occluderDistance: opts.occluderDistance,
    tierSoftness: TIER_PENUMBRA_SOFTNESS[tier] ?? 1.15,
  })
  return light.shadow.radius
}

/** Stadium GI registers this so reserved alpine light setup can cut hemi without a new argument. */
let bakeHemiCut = false

/** @param {boolean} active */
export function setBakeHemiCut(active) {
  bakeHemiCut = Boolean(active)
}

export function bakeHemiCutActive() {
  return bakeHemiCut
}

/**
 * Warm key / cool sky energy split inspired by glsl-studies sun-shaft LightRig.
 * Does not rewrite preset hex colours — only scales existing Three lights so
 * weather presets (`skies`) stay behaviourally intact.
 *
 * @param {object} lights
 * @param {import('three').DirectionalLight} lights.sun
 * @param {import('three').HemisphereLight} lights.hemi
 * @param {object} [opts]
 * @param {boolean} [opts.evening]
 * @param {boolean} [opts.bakeActive] When true, reduce hemi proxy (LOM-14 owns bounce).
 */
export function balanceSunSky({ sun, hemi }, opts = {}) {
  const evening = !!opts.evening
  // Slight key warmth emphasis in daylight; evening keeps cooler fill.
  if (!evening && sun) {
    sun.intensity *= 1.04
  }
  if (hemi) {
    let scale = evening ? 1.08 : 0.97
    const bakeActive = opts.bakeActive ?? bakeHemiCut
    if (bakeActive) scale *= LIGHT_BUDGET.hemiWithBake
    hemi.intensity *= scale
  }
}

/**
 * Shared sun tint for volumetric shafts / dust — must match surface sun energy.
 *
 * @param {import('three').Color} target
 * @param {import('three').DirectionalLight} sun
 * @param {number} [scale=VOLUME_SURFACE_SUN_SCALE]
 */
export function volumeSunTint(target, sun, scale = VOLUME_SURFACE_SUN_SCALE) {
  return target.copy(sun.color).multiplyScalar(sun.intensity * scale)
}

/**
 * Wrap-diffuse weight (shader-skills shading wrap). Pure math for TSL ports.
 * NdotL in [-1,1], wrap in [0,1]. Returns [0,1].
 */
export function wrapDiffuse(ndotL, wrap = 0.35) {
  const w = Math.max(0, Math.min(1, wrap))
  return Math.max(0, (ndotL + w) / (1 + w))
}

/**
 * Analytic upward water-bounce fill colour (cool cyan-green) for architecture
 * near pools. Intensity is a flux hint for a weak Hemisphere/Directional fill —
 * not a second sun. LOM-13 owns specular water; this is diffuse bounce only.
 *
 * @param {number} sunIntensity
 * @param {number} [strength=0.11]
 */
export function waterBounceIntensity(sunIntensity, strength = 0.11) {
  return Math.max(0, sunIntensity) * strength * LIGHT_BUDGET.waterBounce
}

/** Default pool bounce colour (cool reflected skylight + chlorinated water). */
export const WATER_BOUNCE_COLOR = 0x7ec8c9
