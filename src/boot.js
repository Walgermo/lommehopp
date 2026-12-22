import { translatePage, t as tr } from './i18n.js'
import { watchStartup } from './startup.js'
import { restartWithWebGL, webgpuGone } from './gpu/webgl-restart.js'
translatePage(document)
const loading = document.getElementById('loading')
const startup = watchStartup(loading)
import('./main.js').catch((error) => {
  startup.stop()
  console.error('[lommehopp] start failed', error)
  // Lost before the first frame: the start itself fails, not a frame.
  if (webgpuGone(error) && restartWithWebGL()) return
  if (loading.textContent.includes(tr('Laster fjellet …'))) {
    loading.textContent = tr('Kunne ikke laste fjellet. Sjekk forbindelsen og prøv igjen.')
  }
  const retry = document.createElement('button')
  retry.textContent = tr('Last på nytt')
  retry.onclick = () => location.reload()
  const guide = document.createElement('a')
  guide.href = '/spillguide.html'
  guide.textContent = tr('Les spillguiden')
  guide.className = 'guideLink'
  loading.append(retry, guide)
})
