import { WebGPURenderer, PCFShadowMap, REVISION } from 'three/webgpu'
import { preferWebGPU, rendererPreference, webgpuAvailable, rememberWebGPUFailure } from './detect.js'
import { verifyWebGPUDraw, watchRendererLoss } from './renderer-recovery.js'
import { patchMetalDepthStencilFormat, primeDepthAttachment } from './metal-depth-stencil.js'
import { trackCompiles } from './compile-stats.js'
import { benchAttach } from './bench.js'
import { prewarmInternals } from './prewarm.js'
import { useRenderer } from '../core/assets.js'
import { deadline } from '../core/deadline.js'
import { enableGpuStamp, gpuStampAvailable } from './pass-timing.js'
import { installSkySpecular } from './sky-specular.js'

// Adapter and device creation can stay pending on a stuck GPU process.
const INIT_WAIT = 8000

const { revealFor: revealHidden, restore: restoreHidden } = prewarmInternals

/**
 * Optional renderer flags from URL / localStorage.
 * Defaults preserve gameplay look; opt-in only (no silent quality cuts).
 *
 * - `?reversedDepth=1` — better depth precision for SSR/shadows (needs depth-aware TSL)
 * - `?gpuStamp=1` — GPU frame times through three's GPUTimer (pass-timing.js)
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
    gpuStamp: flag('gpuStamp', 'gpuStamp'),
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
 * @param {Record<string, any>} [options]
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
    gpuStamp = features.gpuStamp,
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
    })

  let renderer = build(forceWebGL)
  if (forceWebGL || preference !== 'auto') await renderer.init()
  else {
    const starting = renderer.init()
    try {
      await deadline(starting, INIT_WAIT, 'WebGPU device')
    } catch (error) {
      console.warn('[lommehopp] WebGPU did not start, switching to WebGL 2', error)
      // The canvas has no context yet (see below), so WebGL can take it.
      const stuck = renderer
      starting.then(() => stuck.dispose()).catch(() => {})
      renderer = build(true)
      await renderer.init()
    }
  }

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
  // Mid-run compile hitches show up in __LOMMEHOPP_COMPILES__ (benches, check-compiles).
  trackCompiles(renderer)
  benchAttach(renderer)
  // KTX2 textures transcode to a format this GPU and backend support.
  useRenderer(renderer)

  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFShadowMap
  // r188: dither the final 8-bit output against banding in sky gradients,
  // dusk and dark interiors. It rides in the output colour transform the
  // canvas already needs (sRGB), so it adds no pass.
  renderer.dithering = true
  // r188 reflects the hemisphere light; our own sky reflections already do (sky-specular.js).
  installSkySpecular(renderer)

  const backend = renderer.backend?.isWebGPUBackend ? 'webgpu' : 'webgl'
  canvas.dataset.rendererApi = 'webgpu'
  canvas.dataset.rendererBackend = backend
  canvas.dataset.rendererPreference = preference
  canvas.dataset.threeRevision = String(REVISION)
  if (reversedDepthBuffer) canvas.dataset.reversedDepth = '1'
  if (gpuStamp) {
    enableGpuStamp(renderer)
    canvas.dataset.gpuStamp = '1'
  }

  return {
    renderer,
    api: 'webgpu',
    backend,
    preference,
    forceWebGL: backend === 'webgl',
    revision: REVISION,
    features: {
      reversedDepthBuffer: Boolean(renderer.reversedDepthBuffer),
      gpuStamp: gpuStampAvailable(renderer),
    },
    dispose() {
      renderer.dispose()
    },
  }
}

/**
 * Warm shader pipelines with r187 parallel compileAsync (StandardDrawingPipeline).
 * Safe no-op if the scene/camera is not ready. compileAsync skips shadow maps
 * and post passes; modes with a loading state use prewarm() (prewarm.js),
 * which runs their real draw instead.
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
    // Also build hidden effects (spray, crash debris, lamps' targets) and
    // objects outside the start frustum. compileAsync projects the scene
    // synchronously before its first await, so the reveal is undone before
    // any frame can draw it.
    const changed = []
    revealHidden(scene, camera, null, changed)
    let pending
    try {
      pending = renderer.compileAsync(scene, camera)
    } finally {
      restoreHidden(changed)
    }
    await pending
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
