import { WebGPURenderer, PCFShadowMap, REVISION } from 'three/webgpu'
import { preferWebGPU, rendererPreference, webgpuAvailable, webgpuUsable } from './detect.js'
import { patchMetalDepthStencilFormat, primeDepthAttachment } from './metal-depth-stencil.js'

/**
 * Optional r187 renderer flags from URL / localStorage.
 * Defaults preserve gameplay look; opt-in only (no silent quality cuts).
 *
 * - `?reversedDepth=1` — better depth precision for SSR/shadows (needs depth-aware TSL)
 * - `?gpuStamp=1` — Timestamp Query API for honest GPU pass benches
 */
export function rendererFeatureFlags(search = typeof location !== 'undefined' ? location.search : '') {
  const params = new URLSearchParams(search)
  const flag = (key, storageKey) => {
    const raw = params.get(key)
    if (raw === '1' || raw === 'true' || raw === 'on') return true
    if (raw === '0' || raw === 'false' || raw === 'off') return false
    try {
      const stored = localStorage.getItem(storageKey)
      return stored === '1' || stored === 'true' || stored === 'on'
    } catch {
      return false
    }
  }
  return {
    reversedDepthBuffer: flag('reversedDepth', 'reversedDepth'),
    trackTimestamp: flag('gpuStamp', 'gpuStamp'),
  }
}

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
  const features = rendererFeatureFlags()
  const {
    antialias = true,
    alpha = false,
    powerPreference = 'high-performance',
    forceWebGL: forceWebGLOption = false,
    reversedDepthBuffer = features.reversedDepthBuffer,
    trackTimestamp = features.trackTimestamp,
  } = options

  const wantWebGPU = !forceWebGLOption && (await preferWebGPU()) && preference !== 'webgl'
  let forceWebGL = forceWebGLOption || preference === 'webgl' || !wantWebGPU

  const build = (useWebGL) =>
    new WebGPURenderer({
      canvas,
      antialias,
      alpha,
      powerPreference,
      forceWebGL: useWebGL,
      reversedDepthBuffer,
      trackTimestamp,
    })

  let renderer = build(forceWebGL)
  await renderer.init()

  // If native WebGPU came up but looks unusable after init, rebuild on WebGL.
  if (!forceWebGL && renderer.backend?.isWebGPUBackend && preference === 'auto') {
    const usable = await webgpuUsable()
    if (!usable) {
      renderer.dispose()
      forceWebGL = true
      renderer = build(true)
      await renderer.init()
    }
  }

  // Metal LOM-29: never let pipelines compile with depthStencil.format undefined.
  if (renderer.backend?.isWebGPUBackend) {
    patchMetalDepthStencilFormat(renderer)
    primeDepthAttachment(renderer)
  }

  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFShadowMap

  const backend = renderer.backend?.isWebGPUBackend ? 'webgpu' : 'webgl'
  canvas.dataset.rendererApi = 'webgpu'
  canvas.dataset.rendererBackend = backend
  canvas.dataset.rendererPreference = preference
  canvas.dataset.threeRevision = String(REVISION)
  if (reversedDepthBuffer) canvas.dataset.reversedDepth = '1'
  if (trackTimestamp) canvas.dataset.gpuStamp = '1'

  return {
    renderer,
    api: 'webgpu',
    backend,
    preference,
    forceWebGL,
    revision: REVISION,
    features: {
      reversedDepthBuffer: Boolean(renderer.reversedDepthBuffer),
      trackTimestamp: Boolean(renderer.backend?.trackTimestamp),
    },
    dispose() {
      renderer.dispose()
    },
  }
}

/**
 * Warm shader pipelines with r187 parallel compileAsync (StandardDrawingPipeline).
 * Safe no-op if the scene/camera is not ready.
 *
 * @param {import('three/webgpu').WebGPURenderer} renderer
 * @param {import('three').Object3D} scene
 * @param {import('three').Camera} camera
 */
export async function warmCompile(renderer, scene, camera) {
  if (!renderer?.compileAsync || !scene || !camera) return null
  try {
    // Allocate canvas depth before any NodeMaterial binds depthStencil (Metal LOM-29).
    if (renderer.backend?.isWebGPUBackend) {
      patchMetalDepthStencilFormat(renderer)
      primeDepthAttachment(renderer)
    }
    await renderer.compileAsync(scene, camera)
    return true
  } catch (error) {
    console.warn('[lommehopp] compileAsync warm-up skipped', error)
    return false
  }
}

export { PCFShadowMap, REVISION }

export async function describeRenderer() {
  const features = rendererFeatureFlags()
  return {
    preference: rendererPreference(),
    webgpu: await webgpuAvailable(),
    prefer: await preferWebGPU(),
    revision: REVISION,
    features,
  }
}
