// WebGPU availability and renderer preference for Lommehopp.
// Preference: ?renderer=webgpu|webgl|legacy|auto, then localStorage `renderer`, else auto.
//
// `auto` requires a usable hardware WebGPU adapter. Software adapters
// (SwiftShader, Lavapipe, …) fall back to the WebGPURenderer WebGL 2 backend
// so NodeMaterials still run. Force native WebGPU with `?renderer=webgpu`.

let cachedAvailable = null
let cachedUsable = null

const SOFTWARE_ADAPTER = /swiftshader|lavapipe|llvmpipe|softpipe|\bcpu\b/i

export async function webgpuAvailable() {
  if (cachedAvailable !== null) return cachedAvailable
  if (typeof navigator === 'undefined' || !navigator.gpu) {
    cachedAvailable = false
    return cachedAvailable
  }
  try {
    cachedAvailable = Boolean(await navigator.gpu.requestAdapter())
  } catch {
    cachedAvailable = false
  }
  return cachedAvailable
}

function isSoftwareAdapter(adapter) {
  if (!adapter) return true
  if (adapter.isFallbackAdapter) return true
  const info = adapter.info
  if (!info) return false
  const blob = [info.vendor, info.architecture, info.device, info.description].filter(Boolean).join(' ')
  return SOFTWARE_ADAPTER.test(blob)
}

/**
 * True when WebGPU looks safe for Three.js WebGPURenderer's native backend.
 * Rejects software / fallback adapters that commonly black-screen or drop
 * error scopes under real scene loads (even when tiny mapped buffers succeed).
 */
export async function webgpuUsable() {
  if (cachedUsable !== null) return cachedUsable
  if (!(await webgpuAvailable())) {
    cachedUsable = false
    return cachedUsable
  }
  try {
    const adapter = await navigator.gpu.requestAdapter()
    if (!adapter || isSoftwareAdapter(adapter)) {
      cachedUsable = false
      return cachedUsable
    }
    const device = await adapter.requestDevice()
    try {
      const buffer = device.createBuffer({
        size: 256,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.UNIFORM,
        mappedAtCreation: true,
      })
      buffer.destroy()
      cachedUsable = true
    } catch {
      cachedUsable = false
    } finally {
      try {
        device.destroy?.()
      } catch {
        /* ignore */
      }
    }
  } catch {
    cachedUsable = false
  }
  return cachedUsable
}

export function rendererPreference() {
  if (typeof location === 'undefined') return 'auto'
  const params = new URLSearchParams(location.search)
  const fromUrl = params.get('renderer') || params.get('gpu')
  if (fromUrl === 'webgpu' || fromUrl === 'webgl' || fromUrl === 'legacy' || fromUrl === 'auto') {
    return fromUrl === 'legacy' ? 'webgl' : fromUrl
  }
  try {
    const stored = localStorage.getItem('renderer')
    if (stored === 'webgpu' || stored === 'webgl' || stored === 'auto') return stored
  } catch {
    /* private mode */
  }
  return 'auto'
}

/**
 * True when the caller should request the native WebGPU backend.
 * Forced `?renderer=webgpu` still opts in when any adapter exists (debug).
 * `auto` requires webgpuUsable() (hardware + mapped-buffer probe).
 */
export async function preferWebGPU() {
  const preference = rendererPreference()
  if (preference === 'webgl') return false
  if (preference === 'webgpu') return webgpuAvailable()
  return webgpuUsable()
}
