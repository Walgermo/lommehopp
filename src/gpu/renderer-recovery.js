import { RenderTarget } from 'three/webgpu'
import { vec4 } from 'three/tsl'
import { t } from '../i18n.js'
import { rememberWebGPUFailure } from './detect.js'
import { makeShaderQuad } from './shader-quad.js'

// A single startup readback exercises the actual renderer, shader compilation,
// queue and buffer mapping without touching any game canvas or frame loop.
export async function verifyWebGPUDraw(renderer) {
  const target = new RenderTarget(1, 1, { depthBuffer: false })
  const quad = makeShaderQuad({ fragmentNode: vec4(0, 1, 0, 1) })
  const previous = renderer.getRenderTarget()
  let timer
  try {
    renderer.setRenderTarget(target)
    quad.render(renderer)
    const pixel = await Promise.race([
      renderer.readRenderTargetPixelsAsync(target, 0, 0, 1, 1),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('WebGPU paint timed out')), 3000)
      }),
    ])
    if (pixel[1] !== 255 || pixel[0] || pixel[2]) throw new Error('WebGPU paint failed')
  } finally {
    clearTimeout(timer)
    renderer.setRenderTarget(previous)
    quad.dispose()
    target.dispose()
  }
}

// The same page on the WebGL 2 backend.
function webglUrl() {
  const url = new URL(location.href)
  url.searchParams.set('renderer', 'webgl')
  return url.href
}

// Lost while loading: no run to save, and the loading screen covers the dialog
// below. Seen on iPhone, where a failing WebGPU job ends WebKit's GPU process.
// The URL (not only the session flag) picks WebGL, so this can happen once.
function restartWithWebGL() {
  const loading = document.getElementById('loading')
  const text = document.createElement('span')
  text.textContent = t('Grafikken stoppet. Starter på nytt med WebGL 2 …')
  loading?.append(text)
  location.replace(webglUrl())
}

// After a canvas has a context it cannot switch APIs in place. Pause the
// affected game and let the player choose when to reload on a fresh canvas.
export function watchRendererLoss(renderer, canvas) {
  const onLost = renderer.onDeviceLost
  renderer.onDeviceLost = (info) => {
    onLost.call(renderer, info) // Three stops issuing work to the lost device.
    if (!canvas.isConnected || canvas.dataset.rendererLost) return
    canvas.dataset.rendererLost = '1'
    const native = renderer.backend.isWebGPUBackend
    if (native) rememberWebGPUFailure()
    canvas.dispatchEvent(new Event('rendererlost'))
    if (native && document.body.classList.contains('booting')) return restartWithWebGL()
    if (document.getElementById('rendererRecovery')) return
    const dialog = document.createElement('dialog')
    dialog.id = 'rendererRecovery'
    dialog.className = 'panel'
    dialog.setAttribute('aria-labelledby', 'rendererRecoveryTitle')
    const title = document.createElement('h2')
    title.id = 'rendererRecoveryTitle'
    title.textContent = t('Grafikken stoppet')
    const copy = document.createElement('p')
    copy.textContent = t('Last inn spillet på nytt for å fortsette. Du mister den pågående runden og ulagrede endringer.')
    const restart = document.createElement('button')
    restart.className = 'primary'
    restart.textContent = native ? t('Last inn med WebGL 2') : t('Last inn på nytt')
    restart.onclick = () => {
      if (!native) return location.reload()
      location.replace(webglUrl())
    }
    const dismiss = document.createElement('button')
    dismiss.textContent = t('Lukk')
    dismiss.autofocus = true
    dismiss.onclick = () => dialog.close()
    dialog.onclose = () => dialog.remove()
    dialog.append(title, copy, restart, dismiss)
    document.body.append(dialog)
    dialog.showModal()
  }
}
