import { WebGPURenderer, PCFShadowMap } from 'three/webgpu'
import { preferWebGPU, rendererPreference, webgpuAvailable, webgpuUsable } from './detect.js'

/**
 * Create the game renderer via Three.js WebGPURenderer (official migration path).
 *
 * Prefers the native WebGPU backend when the mapped-buffer probe passes.
 * Otherwise uses the WebGL 2 backend of the same WebGPURenderer so all
 * NodeMaterials / TSL still run. Override with `?renderer=webgpu|webgl`.
 * Custom ShaderMaterial and onBeforeCompile are not supported.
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

  const wantWebGPU = !forceWebGLOption && (await preferWebGPU()) && preference !== 'webgl'
  let forceWebGL = forceWebGLOption || preference === 'webgl' || !wantWebGPU

  let renderer = new WebGPURenderer({
    canvas,
    antialias,
    alpha,
    powerPreference,
    forceWebGL,
  })
  await renderer.init()

  // If native WebGPU came up but looks unusable after init, rebuild on WebGL.
  if (!forceWebGL && renderer.backend?.isWebGPUBackend && preference === 'auto') {
    const usable = await webgpuUsable()
    if (!usable) {
      renderer.dispose()
      forceWebGL = true
      renderer = new WebGPURenderer({
        canvas,
        antialias,
        alpha,
        powerPreference,
        forceWebGL: true,
      })
      await renderer.init()
    }
  }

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
