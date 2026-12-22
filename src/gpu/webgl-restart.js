import { t } from '../i18n.js'
import { rememberWebGPUFailure } from './detect.js'

// Kept free of three: boot.js needs this before any game code has loaded.

// WebKit ends its GPU process when a Metal job fails (seen on iPhone, iOS 27).
// device.lost then stays pending and every later WebGPU call throws one of
// these instead, so they are the only sign that the device is gone.
const GONE = /Unable to make command encoder|popErrorScope failed/

/** @param {unknown} error an Error, a rejection reason or a message */
export const webgpuGone = (error) => GONE.test(String(/** @type {any} */ (error)?.message ?? error ?? ''))

/** The error carried by an `error` or `unhandledrejection` event. */
export const eventError = (/** @type {any} */ event) => event.error ?? event.reason ?? event.message

/** The same page on the WebGL 2 backend. */
export function webglUrl(href) {
  const url = new URL(href)
  url.searchParams.set('renderer', 'webgl')
  return url.href
}

/**
 * Load the page again with WebGL 2, once: the address (not only the session
 * flag) picks WebGL, and a page that already asks for it never restarts.
 *
 * @param {{ location: Location, document: Document }} [page]
 * @returns {boolean} false when the page already runs on WebGL by address
 */
export function restartWithWebGL(page = globalThis) {
  const { location, document } = page
  if (new URL(location.href).searchParams.get('renderer') === 'webgl') return false
  const loading = document.getElementById('loading')
  if (loading?.dataset.restarting) return true
  rememberWebGPUFailure()
  if (loading) {
    loading.dataset.restarting = '1'
    const text = document.createElement('span')
    text.textContent = t('Grafikken stoppet. Starter på nytt med WebGL 2 …')
    loading.append(text)
  }
  location.replace(webglUrl(location.href))
  return true
}
