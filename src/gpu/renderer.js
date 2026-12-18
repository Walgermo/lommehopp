import * as WebGPUThree from 'three/webgpu'
import * as WebGLThree from 'three/webgpu'
import { preferWebGPU, rendererPreference, webgpuAvailable } from './detect.js'

/**
 * Create the game renderer. Prefers Three.js WebGPURenderer (WebGPU backend,
 * with automatic WebGL2 backend when the device lacks WebGPU). Falls back to
 * classic WebGLRenderer when forced via ?renderer=webgl or when init fails.
 *
 * Callers that use ShaderMaterial / onBeforeCompile must either:
 * - run on the legacy (`api: 'webgl'`) path, or
 * - supply NodeMaterial / TSL equivalents for the WebGPU path.
 *
 * @param {HTMLCanvasElement} canvas
 * @param {object} [options]
 * @param {boolean} [options.antialias]
 * @param {boolean} [options.alpha]
 * @param {string} [options.powerPreference]
 * @param {boolean} [options.forceWebGL] Force WebGPURenderer's WebGL2 backend
 * @returns {Promise<{
 *   renderer: import('three').WebGLRenderer | import('three/webgpu').WebGPURenderer,
 *   api: 'webgpu' | 'webgl',
 *   backend: 'webgpu' | 'webgl',
 *   three: typeof WebGPUThree | typeof WebGLThree,
 *   preference: string,
 *   dispose: () => void,
 * }>}
 */
export async function createGameRenderer(canvas, options = {}) {
  const preference = rendererPreference()
  const {
    antialias = true,
    alpha = false,
    powerPreference = 'high-performance',
    forceWebGL = false,
  } = options

  const useWebGPU = forceWebGL ? false : await preferWebGPU()

  if (useWebGPU) {
    try {
      const renderer = new WebGPUThree.WebGPURenderer({
        canvas,
        antialias,
        alpha,
        powerPreference,
        forceWebGL: false,
      })
      await renderer.init()
      const backend = renderer.backend?.isWebGPUBackend ? 'webgpu' : 'webgl'
      // Expose which path booted for HUD / benchmarks.
      canvas.dataset.rendererApi = 'webgpu'
      canvas.dataset.rendererBackend = backend
      return {
        renderer,
        api: 'webgpu',
        backend,
        three: WebGPUThree,
        preference,
        dispose() {
          renderer.dispose()
        },
      }
    } catch (error) {
      console.warn('[lommehopp] WebGPURenderer init failed; using WebGLRenderer', error)
    }
  }

  const renderer = new WebGLThree.WebGLRenderer({
    canvas,
    antialias,
    alpha,
    powerPreference,
  })
  canvas.dataset.rendererApi = 'webgl'
  canvas.dataset.rendererBackend = 'webgl'
  return {
    renderer,
    api: 'webgl',
    backend: 'webgl',
    three: WebGLThree,
    preference,
    dispose() {
      renderer.dispose()
    },
  }
}

export async function describeRenderer() {
  return {
    preference: rendererPreference(),
    webgpu: await webgpuAvailable(),
  }
}
