import { detailEnabled } from './detail-policy.js'
/**
 * Lighting models for the two natural surfaces that dominate the frame:
 * snow and conifer foliage. Both replace three's Lambert model
 * (PhongLightingModel(false)) on a MeshLambertNodeMaterial, keeping its
 * colour/normal/emissive setup, and stay energy-conserving:
 *
 * - Snow: normalised wrap diffuse ((N·L + w) / (1 + w)², Green 2004 /
 *   UE's subsurface wrap): the same total energy as Lambert, spread past the
 *   terminator like light diffusing through the top layer of the pack. The
 *   view-dependent sun terms of the snow shader (glints, glaze, ice GGX and
 *   the forward scatter of powder) are evaluated per light with the light's
 *   own shadowed radiance, so they vanish in shadow and scale with the
 *   weather. Sky-lit terms (Fresnel rim, bank tint) go to indirect light and
 *   take the ambient occlusion. Nothing is added to the diffuse twice.
 * - Foliage: Lambert reflection plus two-sided diffuse transmission
 *   (max(0, −N·L) × transmittance × albedo, UE's "two sided foliage"): a
 *   back-lit bough glows at its rim where the light reaches it.
 */
import * as T from 'three/webgpu'
import {
  BRDF_Lambert,
  cameraWorldMatrix,
  diffuseColor,
  nodeObject,
  normalView,
  vec4,
  vertexColor,
  smoothstep,
} from 'three/tsl'

/** Normalised wrap diffuse factor (replaces the clamped N·L). */
export function wrapDiffuse(dotNL, wrap) {
  const w = nodeObject(wrap)
  return w.add(dotNL).div(w.add(1)).clamp(0, 1).div(w.add(1))
}

/** View-space light direction to world space (for world-space surface terms). */
const toWorld = (direction) => cameraWorldMatrix.mul(vec4(direction, 0)).xyz

export class SnowLightingModel extends T.PhongLightingModel {
  /**
   * @param {object} options
   * @param {number | object} [options.wrap] wrap width (0 = Lambert), or a node with one per colour channel
   * @param {(L: object) => object} [options.shadow] extra visibility of world light direction L (1 = lit)
   * @param {(L: object) => object} [options.sun] view-dependent terms for world light direction L
   *   (rgb per unit light radiance)
   * @param {boolean} [options.gloss] keep the material's own Phong diffuse and highlight, and only add `sun`
   * @param {() => object} [options.sky] sky-lit terms (rgb radiance), occluded by AO
   */
  constructor({ wrap = 0.2, sun = null, sky = null, shadow = null, gloss = false } = {}) {
    super(gloss)
    this.gloss = gloss
    this.wrap = wrap
    this.sun = sun
    this.sky = sky
    this.shadow = shadow
  }

  direct(input, builder) {
    const { lightDirection, lightColor: radiance, reflectedLight } = input
    if (this.gloss) {
      super.direct(input, builder)
      reflectedLight.directSpecular.addAssign(radiance.mul(this.sun(toWorld(lightDirection))))
      return
    }
    const lightColor = this.shadow ? radiance.mul(this.shadow(toWorld(lightDirection))) : radiance
    const dotNL = normalView.dot(lightDirection)
    const irradiance = wrapDiffuse(dotNL, this.wrap).mul(lightColor)
    reflectedLight.directDiffuse.addAssign(irradiance.mul(BRDF_Lambert({ diffuseColor: diffuseColor.rgb })))
    if (this.sun) reflectedLight.directSpecular.addAssign(lightColor.mul(this.sun(toWorld(lightDirection))))
  }

  indirect(builder) {
    super.indirect(builder)
    if (!this.sky) return
    const { ambientOcclusion, reflectedLight } = builder.context
    reflectedLight.indirectSpecular.addAssign(this.sky().mul(ambientOcclusion))
  }
}

export class FoliageLightingModel extends T.PhongLightingModel {
  /** @param {{ transmission?: number }} [options] fraction of the albedo transmitted */
  constructor({ transmission = 0.18 } = {}) {
    super(false)
    this.transmission = transmission
  }

  direct({ lightDirection, lightColor, reflectedLight }) {
    const dotNL = normalView.dot(lightDirection)
    // Reflection on the lit side, transmission out of the far side.
    // Dense snow is much less transmissive than the sparse tips.
    const optical = detailEnabled('transmission')
      ? smoothstep(0.05, 0.73, diffuseColor.b).mul(-0.84).add(1)
      : 1
    const through = dotNL.negate().clamp(0, 1).mul(this.transmission).mul(optical)
    const irradiance = dotNL.clamp(0, 1).add(through).mul(lightColor)
    reflectedLight.directDiffuse.addAssign(irradiance.mul(BRDF_Lambert({ diffuseColor: diffuseColor.rgb })))
  }
}

/** Give a Lambert node material one of these lighting models. */
export function useLightingModel(material, make) {
  material.setupLightingModel = make
  const key = material.customProgramCacheKey
  const name = make.name || 'surface'
  material.customProgramCacheKey = function () {
    return key.call(this) + '|' + name
  }
  return material
}

// Use the shadowed incident radiance. The double fold at the seam is
// encoded in the existing per-vertex shading, including flutter.
export class FabricLightingModel extends T.PhysicalLightingModel {
  direct(input, builder) {
    super.direct(input, builder)
    const { lightDirection, lightColor, reflectedLight } = input
    const thin = smoothstep(0.68, 0.84, vertexColor().r)
    const back = normalView.dot(lightDirection).negate().saturate()
    const transmitted = lightColor.mul(back).mul(thin.mul(0.25).add(0.065))
    reflectedLight.directDiffuse.addAssign(transmitted.mul(BRDF_Lambert({ diffuseColor: diffuseColor.rgb })))
  }
}
