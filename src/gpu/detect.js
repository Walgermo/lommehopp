// WebGPU availability and renderer preference for Lommehopp.
// Preference: ?renderer=webgpu|webgl|legacy|auto, then localStorage `renderer`, else auto.

let cached = null

export async function webgpuAvailable() {
  if (cached !== null) return cached
  if (typeof navigator === 'undefined' || !navigator.gpu) {
    cached = false
    return cached
  }
  try {
    cached = Boolean(await navigator.gpu.requestAdapter())
  } catch {
    cached = false
  }
  return cached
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

/** True when the caller should use WebGPURenderer (node materials). */
export async function preferWebGPU() {
  const preference = rendererPreference()
  if (preference === 'webgl') return false
  if (preference === 'webgpu') return true
  return webgpuAvailable()
}
