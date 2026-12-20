import { rendererPreference } from '../../gpu/detect.js'

// A separate course with its own films. Never infer it from the global
// quality setting or silently change the target list during a replay.
const params = new URLSearchParams(globalThis.location?.search)
export const touch =
  globalThis.navigator?.maxTouchPoints > 0 || !!globalThis.matchMedia?.('(any-pointer: coarse)').matches
export const mac = /^Mac/.test(globalThis.navigator?.platform) && !touch
export const metal =
  mac && !!globalThis.navigator.gpu && params.get('grafikk') === 'metal' && rendererPreference() !== 'webgl'

// A shared Extreme link must still select the full course on iPadOS
// (which often reports MacIntel) and on WebGL without compute shaders.
export const portable = params.get('grafikk') === 'extreme' || (touch && params.get('stress') === '1')
export const expanded = metal || portable
export const extreme =
  portable ||
  (metal &&
    params.get('stress') === '1' &&
    !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches)

export function profileUrl(enabled, stress = false) {
  const url = new URL(location.href)
  url.searchParams.delete('stress')
  url.searchParams.delete('debris')
  if (touch || portable) {
    // Keep an explicit WebGL choice and the player's regular quality preset.
    if (['metal', 'extreme'].includes(url.searchParams.get('grafikk'))) url.searchParams.delete('grafikk')
    if (enabled) url.searchParams.set('stress', '1')
    return url.href
  }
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
