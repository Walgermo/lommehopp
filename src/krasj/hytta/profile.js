import { rendererPreference } from '../../gpu/detect.js'

// A separate course with its own films. Never infer it from the global
// quality setting or silently change the target list during a replay.
const params = new URLSearchParams(globalThis.location?.search)
export const mac = /^Mac/.test(globalThis.navigator?.platform) && !globalThis.navigator.maxTouchPoints
export const metal =
  mac && !!globalThis.navigator.gpu && params.get('grafikk') === 'metal' && rendererPreference() !== 'webgl'

export const extreme =
  metal &&
  params.get('stress') === '1' &&
  !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches

export function profileUrl(enabled, stress = false) {
  const url = new URL(location.href)
  url.searchParams.delete('stress')
  url.searchParams.delete('debris')
  if (enabled) {
    if (stress) url.searchParams.set('stress', '1')
    url.searchParams.set('grafikk', 'metal')
    url.searchParams.set('renderer', 'webgpu')
  } else {
    url.searchParams.delete('grafikk')
    url.searchParams.delete('renderer')
  }
  return url.href
}
