import { translatePage, t as tr } from './i18n.js'
translatePage(document)
import('./main.js').catch(() => {
  const loading = document.getElementById('loading')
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
