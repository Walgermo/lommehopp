/**
 * How transparent draws take part in depth of field (src/gpu/compact-lens.js).
 *
 * Opaque draws own the packed view-Z (src/gpu/view-z-mrt.js) and the lens
 * blurs each pixel by that distance. A transparent draw writes no distance,
 * so on its own it would take the focus of whatever is behind it: a flame in
 * front of a far wall gets the wall's blur and dissolves. Shipped engines
 * give the material a choice, and so does this module (one flag per
 * material, `transparentFocus(material, pass)`):
 *
 * - 'after-dof' — the material draws into a separate premultiplied
 *   translucency layer of the same MRT draw, and the lens composites that
 *   layer over the blurred scene, after depth of field (Unreal's "After DOF"
 *   translucency pass / separate translucency; HDRP's "After post-process"
 *   transparents). For emissive and small effects that should stay crisp:
 *   flames, embers, sparks, candle glow, fireworks, spray and splash. The
 *   scene behind still occludes them through the shared depth buffer.
 * - 'own' — the material writes its distance into view-Z, weighted by its
 *   alpha (HDRP's "transparent depth postpass", alpha-weighted instead of
 *   thresholded so thin glass only pulls the focus partway). For glass and
 *   other surfaces that should take the focus of their own distance.
 * - unset — the focus of what is behind (the default; fog, haze, shadows
 *   on the ground).
 *
 * As in those engines, the two passes do not sort with each other: an
 * unflagged transparent in front of an 'after-dof' effect does not dim it.
 * Flag both alike where that matters.
 *
 * Without a translucency layer (the alpine lens, single-attachment WebGL
 * without per-attachment blending) 'after-dof' falls back to 'own'. Targets
 * that do not opt in (screen-reflection captures, mirrors, shadow maps,
 * ytelse's direct path) draw every material as before.
 */
import * as T from 'three/webgpu'
import { float, output, vec4 } from 'three/tsl'

export const AFTER_DOF = 'after-dof'
export const OWN_FOCUS = 'own'
const PASSES = new Set([AFTER_DOF, OWN_FOCUS])

// An own enumerable string property: part of three's material cache key
// (RenderObject.getMaterialCacheKey), so flagged and unflagged twins with
// identical node graphs never share a program.
const KEY = 'transparentFocus'

/**
 * Give a transparent material its depth-of-field pass. Returns the material.
 *
 * @template {T.Material} M
 * @param {M} material transparent, Normal or Additive blending
 * @param {'after-dof' | 'own'} [pass]
 * @returns {M}
 */
export function transparentFocus(material, pass = AFTER_DOF) {
  if (!PASSES.has(pass)) throw new RangeError('unknown transparent focus pass ' + pass)
  if (!material?.transparent) throw new TypeError('transparentFocus() needs a transparent material')
  if (pass === AFTER_DOF && !layerBlending(material))
    throw new RangeError('after-dof needs Normal or Additive blending, not ' + material.blending)
  // @ts-ignore own property on purpose (see KEY)
  material[KEY] = pass
  return material
}

/** The material's pass, or null. */
export function focusPass(material) {
  const pass = material?.[KEY]
  return material?.transparent && PASSES.has(pass) ? pass : null
}

/** 'over' | 'add' for blendings the layer can carry, else null. */
export function layerBlending(material) {
  if (material.blending === T.NormalBlending) return 'over'
  if (material.blending === T.AdditiveBlending) return 'add'
  return null
}

/**
 * Coverage weight a draw writes into the packed view-Z alpha (0 = keep what
 * is underneath, 1 = own). `layer`: whether the target has a translucency
 * layer. Pure policy; node tests pin it.
 *
 * @returns {'opaque' | 'alpha' | 'none'}
 */
export function viewZWeight(material, owns, { layer = false, transparents = false } = {}) {
  if (owns) return 'opaque'
  if (!transparents) return 'none'
  const pass = focusPass(material)
  if (pass === OWN_FOCUS || (pass === AFTER_DOF && !layer)) return 'alpha'
  return 'none'
}

/** What a draw writes into the translucency layer: 'colour' | 'none'. */
export function layerWrite(material) {
  return focusPass(material) === AFTER_DOF ? 'colour' : 'none'
}

/** Colour attachment: everything except the draws that go to the layer. */
export class SceneColourNode extends T.Node {
  static get type() {
    return 'SceneColourNode'
  }

  constructor() {
    super('vec4')
  }

  setup(builder) {
    // Zero is a no-op under Normal and Additive blending (both colour and alpha).
    return layerWrite(builder.material) === 'colour' ? vec4(0) : output
  }
}

/**
 * Translucency layer, premultiplied, blended One / OneMinusSrcAlpha: alpha
 * is the coverage of the layer, i.e. how much of the blurred scene it hides.
 */
export class TranslucencyNode extends T.Node {
  static get type() {
    return 'TranslucencyNode'
  }

  constructor() {
    super('vec4')
  }

  setup(builder) {
    const material = builder.material
    const write = layerWrite(material)
    if (write === 'none') return vec4(0)
    const a = output.a
    const rgb = material.premultipliedAlpha === true ? output.rgb : output.rgb.mul(a)
    return vec4(rgb, layerBlending(material) === 'add' ? float(0) : a)
  }
}

/** Premultiplied "over" for the layer attachment. */
export function layerBlendMode() {
  const mode = new T.BlendMode(T.CustomBlending)
  mode.blendSrc = T.OneFactor
  mode.blendDst = T.OneMinusSrcAlphaFactor
  mode.blendSrcAlpha = T.OneFactor
  mode.blendDstAlpha = T.OneMinusSrcAlphaFactor
  return mode
}

/**
 * Whether this renderer can blend MRT attachments independently (the
 * layer and the view-Z keep-unowned blend need it). WebGPU always can;
 * WebGL2 needs OES_draw_buffers_indexed, otherwise three applies the
 * material's blending to every attachment.
 */
export function separateBlending(renderer) {
  const backend = renderer?.backend
  if (!backend?.isWebGLBackend) return true
  try {
    return Boolean(backend.drawBuffersIndexedExt ?? backend.extensions?.get?.('OES_draw_buffers_indexed'))
  } catch {
    return false
  }
}
