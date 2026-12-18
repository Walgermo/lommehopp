import { WebGPURenderer, PCFShadowMap } from 'three/webgpu'
import { preferWebGPU, rendererPreference, webgpuAvailable } from './detect.js'

/**
 * Create the game renderer via Three.js WebGPURenderer (official migration path).
 *
 * Prefers the WebGPU backend when available. Uses the WebGL 2 backend when
 * WebGPU is missing or when `?renderer=webgl` / `forceWebGL` is set.
 * Custom ShaderMaterial and onBeforeCompile are not supported — use node
 * materials / TSL.
 *
 * @param {HTMLCanvasElement} canvas
 * @param {object} [options]
 */
export async function createGameRenderer(canvas, options = {}) {
  const preference = rendererPreference()
  const {
    antialias = true,
    alpha = false,
    powerPreference = 'high-performance',
    forceWebGL: forceWebGLOption = false,
  } = options

  const wantWebGPU =
    !forceWebGLOption && (preference === 'webgpu' || (preference === 'auto' && (await preferWebGPU())))
  const forceWebGL = forceWebGLOption || preference === 'webgl' || !wantWebGPU

  const renderer = new WebGPURenderer({
    canvas,
    antialias,
    alpha,
    powerPreference,
    forceWebGL,
  })
  await renderer.init()

  const backend = renderer.backend?.isWebGPUBackend ? 'webgpu' : 'webgl'
  canvas.dataset.rendererApi = 'webgpu'
  canvas.dataset.rendererBackend = backend
  canvas.dataset.rendererPreference = preference

  return {
    renderer,
    api: 'webgpu',
    backend,
    preference,
    forceWebGL,
    dispose() {
      renderer.dispose()
    },
  }
}

export { PCFShadowMap }

export async function describeRenderer() {
  return {
    preference: rendererPreference(),
    webgpu: await webgpuAvailable(),
    prefer: await preferWebGPU(),
  }
}
