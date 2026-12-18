/**
 * Metal LOM-29: NodeMaterial pipelines fail when depthStencil.format is undefined
 * (half-initialized DepthTexture on an RT / shadow map / canvas depth buffer).
 *
 * Patch getCurrentDepthStencilFormat so any depth-bearing pass falls back to a
 * known-good GPU format instead of leaving `format: undefined` on the pipeline
 * descriptor. Also primes the default framebuffer depth before warmCompile.
 */

const DEPTH24 = 'depth24plus'
const DEPTH32 = 'depth32float'

/**
 * Ensure canvas / RT depth attachments exist on the GPU before pipelines compile.
 * @param {import('three/webgpu').WebGPURenderer} renderer
 * @param {import('three').RenderTarget | null} [renderTarget]
 */
export function primeDepthAttachment(renderer, renderTarget = null) {
  if (!renderer) return
  try {
    if (renderTarget) {
      if (renderTarget.depthBuffer !== false && typeof renderer.initRenderTarget === 'function') {
        renderer.initRenderTarget(renderTarget)
      }
      return
    }
    const utils = renderer.backend?.textureUtils
    if (utils?.getDepthBuffer && renderer.depth) {
      utils.getDepthBuffer(Boolean(renderer.depth), Boolean(renderer.stencil))
    }
  } catch {
    // Best-effort — pipeline fallback below still covers undefined format.
  }
}

/**
 * Patch WebGPUBackend utils so depthStencil.format is never undefined when
 * renderContext.depth is true. Idempotent.
 * @param {import('three/webgpu').WebGPURenderer} renderer
 */
export function patchMetalDepthStencilFormat(renderer) {
  const utils = renderer?.backend?.utils
  if (!utils?.getCurrentDepthStencilFormat || utils.__lommehoppDepthStencilPatched) return

  const original = utils.getCurrentDepthStencilFormat.bind(utils)
  const fallback = () => (renderer.reversedDepthBuffer ? DEPTH32 : DEPTH24)

  utils.getCurrentDepthStencilFormat = (renderContext) => {
    let format = original(renderContext)
    if (renderContext?.depth && (format === undefined || format === null)) {
      // DepthTexture present but GPU format not allocated yet — try once, then fall back.
      const depthTexture = renderContext.depthTexture
      if (depthTexture && renderer.backend?.textureUtils?.createTexture) {
        try {
          const data = renderer.backend.get(depthTexture)
          if (!data?.format && !data?.texture) {
            renderer.backend.textureUtils.createTexture(depthTexture, {
              width: depthTexture.image?.width || 1,
              height: depthTexture.image?.height || 1,
            })
          }
          format = utils.getTextureFormatGPU(depthTexture)
        } catch {
          format = null
        }
      }
      if (format === undefined || format === null) format = fallback()
    }
    return format
  }

  utils.__lommehoppDepthStencilPatched = true
}
