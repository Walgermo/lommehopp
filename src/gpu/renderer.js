import { probeViewZ } from './view-z-target.js'
import { WebGPURenderer, PCFShadowMap, REVISION } from 'three/webgpu'
import { preferWebGPU, rendererPreference, webgpuAvailable, rememberWebGPUFailure } from './detect.js'
import { verifyWebGPUDraw, watchRendererLoss } from './renderer-recovery.js'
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
 * Prefers native WebGPU when the initialized device passes a one-pixel draw.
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

  const forceWebGL = forceWebGLOption || !(await preferWebGPU())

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

  // r187 binds the WebGPU canvas lazily. Test only an offscreen target
  // before the first canvas draw so a failed probe leaves it free for GL.
  if (renderer.backend.isWebGPUBackend) {
    patchMetalDepthStencilFormat(renderer)
    if (preference === 'auto') {
      try {
        await verifyWebGPUDraw(renderer)
      } catch (error) {
        console.warn('[lommehopp] WebGPU draw failed, switching to WebGL 2', error)
        await renderer.dispose()
        renderer = build(true)
        await renderer.init()
      }
    }
  }

  if (renderer.backend.isWebGPUBackend) primeDepthAttachment(renderer)
  // Also cover Three's own initialization fallback.
  else if (!forceWebGL && preference === 'auto') rememberWebGPUFailure()
  watchRendererLoss(renderer, canvas)
  if (options.viewZ) await probeViewZ(renderer)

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
    forceWebGL: backend === 'webgl',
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
