import { t as tr } from './i18n.js'
import { eventError, restartWithWebGL, webgpuGone } from './gpu/webgl-restart.js'

// What the loading screen is waiting for. Shown when a start takes too long,
// so a report from a phone (no console there) says where it stopped.
let stage = 'code'
export function startupStage(name) {
  stage = name
}

const SLOW = 20000
// One failed frame can recover. The loop throwing every frame cannot.
const FRAME_ERRORS = 5

/** The same page with the lightest graphics and no warm-up. */
export function simpleGraphicsUrl(href) {
  const url = new URL(href)
  url.searchParams.set('renderer', 'webgl')
  url.searchParams.set('grafikk', 'ytelse')
  url.searchParams.set('prewarm', '0')
  return url.href
}

/**
 * Never leave the loading text standing alone: after `slow` ms, or when frames
 * keep failing, add the reason and a way on. The game may still start; the
 * help disappears with the loading screen. When it is WebGPU that keeps failing,
 * load the page once more with WebGL 2 instead.
 *
 * @param {HTMLElement} loading
 * @param {{ slow?: number, window?: Window & typeof globalThis }} [options]
 * @returns {{ help: (message: string, error?: unknown) => void, stop: () => void }}
 */
export function watchStartup(loading, { slow = SLOW, window: win = window } = {}) {
  let errors = 0
  let lastError
  let details
  const onWebGPU = () => win.document?.getElementById('view')?.dataset.rendererBackend === 'webgpu'
  const describe = () =>
    stage + (lastError ? ': ' + String(lastError?.message ?? lastError).slice(0, 160) : '')
  const stop = () => {
    clearTimeout(timer)
    win.removeEventListener('error', onError)
    win.removeEventListener('unhandledrejection', onError)
  }
  const help = (message, error = lastError) => {
    lastError = error
    if (loading.hidden) return stop()
    if (details) {
      details.textContent = describe()
      return
    }
    const doc = loading.ownerDocument
    const text = doc.createElement('span')
    text.textContent = message
    const simple = doc.createElement('button')
    simple.textContent = tr('Prøv med enklere grafikk')
    simple.onclick = () => win.location.replace(simpleGraphicsUrl(win.location.href))
    const retry = doc.createElement('button')
    retry.textContent = tr('Last på nytt')
    retry.onclick = () => win.location.reload()
    details = doc.createElement('small')
    details.textContent = describe()
    loading.append(text, simple, retry, details)
  }
  const onError = (event) => {
    if (loading.hidden) return stop()
    lastError = eventError(event)
    errors++
    // The page is still loading, so there is no run to lose: try WebGL first.
    if ((errors >= FRAME_ERRORS || webgpuGone(lastError)) && onWebGPU() && restartWithWebGL(win)) return stop()
    if (errors >= FRAME_ERRORS || details) help(tr('Noe gikk galt da spillet skulle starte.'))
  }
  const timer = setTimeout(() => help(tr('Dette tar lengre tid enn vanlig.')), slow)
  win.addEventListener('error', onError)
  win.addEventListener('unhandledrejection', onError)
  return { help, stop }
}
