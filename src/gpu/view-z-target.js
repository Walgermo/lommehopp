import * as T from 'three/webgpu'
import { positionView, texture, vec4 } from 'three/tsl'
import { primeDepthAttachment } from './metal-depth-stencil.js'
import { makeShaderQuad } from './shader-quad.js'
import { makeViewZPass } from './view-z.js'

const singleChannel = new WeakSet()

function distanceTarget(format) {
  // Metal LOM-29: keep a private depth buffer for occlusion, sample only
  // colour. Nearest filtering keeps zero sky from bleeding into silhouettes.
  return new T.RenderTarget(1, 1, {
    type: T.FloatType,
    format,
    colorSpace: T.NoColorSpace,
    minFilter: T.NearestFilter,
    magFilter: T.NearestFilter,
    depthBuffer: true,
    stencilBuffer: false,
    samples: 0,
  })
}

// Once per renderer, before building the lens or pond. Write a distance
// beyond half-float precision and sample it as the post passes do. Use RGBA8
// for readback since WebGL implementations can restrict RED readPixels.
export async function probeViewZ(renderer) {
  if (renderer.backend.isWebGLBackend && !renderer.getContext().getExtension('EXT_color_buffer_float')) return
  const previous = renderer.getRenderTarget()
  const probe = distanceTarget(T.RedFormat)
  const output = new T.RenderTarget(1, 1, { depthBuffer: false })
  const write = makeShaderQuad({ fragmentNode: vec4(2048.25, 0, 0, 1), depthTest: true, depthWrite: true })
  write.material.blending = T.NoBlending
  const match = texture(probe.texture).r.equal(2048.25)
  const read = makeShaderQuad({ fragmentNode: vec4(0, match.select(1, 0), 0, 1) })
  let timer
  try {
    primeDepthAttachment(renderer, probe)
    renderer.setRenderTarget(probe)
    write.render(renderer)
    renderer.setRenderTarget(output)
    read.render(renderer)
    const pixel = await Promise.race([
      renderer.readRenderTargetPixelsAsync(output, 0, 0, 1, 1),
      new Promise((resolve) => {
        timer = setTimeout(resolve, 1000)
      }),
    ])
    if (pixel?.[1] === 255 && pixel[0] === 0 && pixel[2] === 0) singleChannel.add(renderer)
  } catch {
    // A failed optional format check leaves this renderer on RGBA32F.
  } finally {
    clearTimeout(timer)
    renderer.setRenderTarget(previous)
    write.dispose()
    read.dispose()
    probe.dispose()
    output.dispose()
  }
}

export function makeViewZBuffer(renderer, name) {
  const target = distanceTarget(singleChannel.has(renderer) ? T.RedFormat : T.RGBAFormat)
  target.texture.name = name
  const material = new T.NodeMaterial()
  material.name = name + 'Pack'
  material.fog = false
  material.toneMapped = false
  material.blending = T.NoBlending
  material.depthTest = true
  material.depthWrite = true
  // Summit ridges are visible from behind. The pass also preserves each
  // source's own culling, alpha masks and deforming positions.
  material.side = T.DoubleSide
  material.fragmentNode = vec4(positionView.z.negate(), 0, 0, 1)
  return { target, pass: makeViewZPass(material) }
}
