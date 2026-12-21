/**
 * Packed linear view-Z as a second colour output of the scene draw itself.
 *
 * Metal LOM-29: post passes never sample a DepthTexture. The colour draw keeps
 * a private depth buffer for occlusion and writes positive view distance into
 * a half-float colour attachment (0 = sky / background, the clear value).
 * This replaces the former second scene pass with override materials.
 *
 * Coverage matches the colour exactly: alphaTest, maskNode and Discard() in a
 * custom fragmentNode cut both outputs. Draws that should not own a distance
 * (no depthWrite, allowOverride = false, points, particle quads, sprites)
 * write alpha 0, and the attachment blends by source alpha, so they leave the
 * distance underneath untouched.
 */
import * as T from 'three/webgpu'
import { float, mrt, output, positionView, select, vec4 } from 'three/tsl'

const VIEW_Z = Symbol('lommehoppViewZ')
const PATCHED = Symbol('lommehoppViewZOutput')

/**
 * Distance from a sampled view-Z texel. Owners write alpha 1 over a clear
 * alpha of 0, so after an MSAA resolve alpha is the covered fraction and
 * r / alpha is the mean distance of the covered samples, not a blend with
 * the 0 sky sentinel. Single-sample targets have alpha 0 or 1.
 */
export function unpackViewZ(packed) {
  return select(packed.w.greaterThan(0.001), packed.x.div(packed.w.max(0.001)), float(0))
}

/**
 * Fraction of the texel covered by distance owners (opaque draws). Alpha-to-
 * coverage cut-outs count by the samples they cover (src/gpu/cutout.js).
 */
export function viewZCoverage(packed) {
  return packed.w
}

/** Whether a draw owns the distance of the pixels it covers. */
export function writesViewZ(material, object, geometry) {
  return Boolean(
    material?.depthWrite &&
      material.allowOverride !== false &&
      !object?.isPoints &&
      !object?.isSprite &&
      !geometry?.attributes?.particleCenter,
  )
}

class PackedViewZNode extends T.Node {
  static get type() {
    return 'PackedViewZNode'
  }

  constructor() {
    super('vec4')
  }

  setup(builder) {
    // depthWrite / allowOverride are part of the material cache key and
    // points / particle quads change geometry or topology, so each variant
    // compiles its own program.
    const own = writesViewZ(builder.material, builder.object, builder.geometry)
    return vec4(positionView.z.negate(), 0, 0, own ? 1 : 0)
  }
}

// dst = z · a + dst · (1 − a): owners overwrite, everything else keeps.
const keepUnowned = new T.BlendMode(T.CustomBlending)
keepUnowned.blendSrc = T.SrcAlphaFactor
keepUnowned.blendDst = T.OneMinusSrcAlphaFactor
keepUnowned.blendSrcAlpha = T.OneFactor
keepUnowned.blendDstAlpha = T.OneMinusSrcAlphaFactor

// NodeMaterial routes only the lit path through renderer.getMRT(). Materials
// with a raw fragmentNode (summit ridges, coast, water, banks) would leave the
// distance at zero and open holes in the sky test. Give them the same struct.
function installFragmentNodeOutput() {
  const proto = T.NodeMaterial.prototype
  if (proto[PATCHED]) return
  const base = proto.setupOutput
  proto.setupOutput = function (builder, node) {
    const result = base.call(this, builder, node)
    if (this.fragmentNode === null || result?.isOutputStructNode) return result
    const renderer = builder.renderer
    const target = renderer.getMRT()
    if (!target?.[VIEW_Z] || renderer.getRenderTarget() === null) return result
    output.assign(result)
    return target
  }
  proto[PATCHED] = true
}

/**
 * Colour + view-Z render target and the MRT that fills both in one draw.
 *
 * @param {object} options
 * @param {string} options.colour texture name of attachment 0
 * @param {string} options.viewZ texture name of attachment 1
 * @param {number} [options.samples=0]
 * @param {number} [options.type] colour attachment type; HalfFloatType = scene-linear HDR
 *   (then stored linear), otherwise 8-bit sRGB
 */
export function makeViewZTarget({ colour, viewZ, samples = 0, type = T.UnsignedByteType, colorSpace }) {
  installFragmentNodeOutput()
  const hdr = type === T.HalfFloatType || type === T.FloatType
  const target = new T.RenderTarget(1, 1, {
    count: 2,
    type,
    colorSpace: colorSpace ?? (hdr ? T.NoColorSpace : T.SRGBColorSpace),
    depthBuffer: true,
    stencilBuffer: false,
    samples,
  })
  const [image, distance] = target.textures
  image.name = colour
  // Half float keeps ~0.05 % relative precision out to the far plane, can be
  // multisampled and resolved, and blends on both backends.
  distance.name = viewZ
  distance.type = T.HalfFloatType
  distance.format = T.RGBAFormat
  distance.colorSpace = T.NoColorSpace
  distance.minFilter = T.NearestFilter
  distance.magFilter = T.NearestFilter
  distance.generateMipmaps = false

  const node = mrt({ [colour]: output, [viewZ]: new PackedViewZNode() })
  node.setBlendMode(colour, new T.BlendMode(T.MaterialBlending))
  node.setBlendMode(viewZ, keepUnowned)
  node.setClearColor(viewZ, 0x000000, 0)
  node[VIEW_Z] = true

  return {
    target,
    mrt: node,
    get colour() {
      return target.textures[0]
    },
    get viewZ() {
      return target.textures[1]
    },
    /**
     * Draw the scene once into colour and distance. The caller owns clear
     * colour, background and visibility.
     */
    render(renderer, scene, camera) {
      const previous = renderer.getMRT()
      const autoClear = renderer.autoClear
      renderer.setRenderTarget(target)
      renderer.setMRT(node)
      // Both attachments start cleared: 0 = sky for the distance.
      renderer.autoClear = true
      try {
        renderer.render(scene, camera)
      } finally {
        renderer.autoClear = autoClear
        renderer.setMRT(previous)
      }
    },
    dispose() {
      target.dispose()
    },
  }
}

// WEBGL_multisampled_render_to_texture (some Android/Quest GPUs) allows only
// COLOR_ATTACHMENT0, and three takes that path for every MRT slot when the
// extension exists. Two-attachment targets stay single-sample there.
function singleAttachmentMsaa(renderer) {
  const backend = renderer?.backend
  return Boolean(backend?.isWebGLBackend && backend.extensions?.has('WEBGL_multisampled_render_to_texture'))
}

/** MSAA sample count a colour + view-Z target can use on this renderer. */
export function viewZSamples(renderer, wanted = 4) {
  return wanted > 1 && !singleAttachmentMsaa(renderer) ? wanted : 0
}

/**
 * Run `draw` (which may switch render targets any number of times) with
 * `enter()` in effect exactly while `target` is the renderer's current
 * render target and `leave()` otherwise. Used to give one target its MRT,
 * coverage cut-outs and AO while mirrors, captures and shadow maps drawn in
 * between keep the plain state.
 *
 * @template R
 * @param {import('three/webgpu').Renderer} renderer
 * @param {import('three/webgpu').RenderTarget} target
 * @param {{ enter: () => void, leave: () => void }} scope
 * @param {() => R} draw
 * @returns {R}
 */
export function withTargetScope(renderer, target, { enter, leave }, draw) {
  const own = Object.prototype.hasOwnProperty.call(renderer, 'setRenderTarget')
  const original = renderer.setRenderTarget
  let inside = false
  const sync = () => {
    const now = renderer.getRenderTarget() === target
    if (now === inside) return
    inside = now
    if (now) enter()
    else leave()
  }
  renderer.setRenderTarget = function (...args) {
    const result = original.apply(this, args)
    sync()
    return result
  }
  try {
    sync()
    return draw()
  } finally {
    if (own) renderer.setRenderTarget = original
    else delete renderer.setRenderTarget
    if (inside) {
      inside = false
      leave()
    }
  }
}
