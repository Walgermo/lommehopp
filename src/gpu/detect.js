// WebGPU availability and renderer preference for Lommehopp.
// Preference: ?renderer=webgpu|webgl|legacy|auto, then localStorage `renderer`, else auto.
//
// `auto` requires a usable hardware WebGPU adapter. Software adapters
// (SwiftShader, Lavapipe, …) fall back to the WebGPURenderer WebGL 2 backend
// so NodeMaterials still run. Force native WebGPU with `?renderer=webgpu`.

import { deadline } from '../core/deadline.js'

let adapterCheck
// A GPU process that never answers must not hold the loading screen.
const ADAPTER_WAIT = 4000
const fallbackKey = 'lommehopp.webglFallback'

const SOFTWARE_ADAPTER = /swiftshader|lavapipe|llvmpipe|softpipe|\bcpu\b/i

// Cache only adapter availability. The paint check belongs to each actual
// renderer device, including a second renderer opened for the ski lodge.
async function checkAdapter() {
  try {
    const adapter = await deadline(
      globalThis.navigator?.gpu?.requestAdapter({ powerPreference: 'high-performance' }),
      ADAPTER_WAIT,
      'WebGPU adapter',
    )
    return { available: Boolean(adapter), hardware: !isSoftwareAdapter(adapter) }
  } catch {
    return { available: false, hardware: false }
  }
}

export async function webgpuAvailable() {
  return (await (adapterCheck ??= checkAdapter())).available
}

function isSoftwareAdapter(adapter) {
  if (!adapter) return true
  const info = adapter.info
  if (adapter.isFallbackAdapter || info?.isFallbackAdapter) return true
  if (!info) return false
  const blob = [info.vendor, info.architecture, info.device, info.description].filter(Boolean).join(' ')
  return SOFTWARE_ADAPTER.test(blob)
}

export function rememberWebGPUFailure() {
  try {
    sessionStorage.setItem(fallbackKey, '1')
  } catch {
    // The current renderer can still fall back with storage disabled.
  }
}

export async function webgpuUsable() {
  try {
    if (sessionStorage.getItem(fallbackKey) === '1') return false
  } catch {
    // Storage may be blocked.
  }
  return (await (adapterCheck ??= checkAdapter())).hardware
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
 * `auto` requires webgpuUsable() (hardware + session policy).
 */
export async function preferWebGPU() {
  const preference = rendererPreference()
  if (preference === 'webgl') return false
  if (preference === 'webgpu') return webgpuAvailable()
  return webgpuUsable()
}
