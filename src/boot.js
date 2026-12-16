import('./main.js').catch(() => {
  const loading = document.getElementById('loading')
  if (loading.textContent.includes('Laster fjellet')) {
    loading.textContent = 'Kunne ikke laste fjellet. Sjekk forbindelsen og prøv igjen.'
  }
  const retry = document.createElement('button')
  retry.textContent = 'Last på nytt'
  retry.onclick = () => location.reload()
  const guide = document.createElement('a')
  guide.href = '/spillguide.html'
  guide.textContent = 'Les spillguiden'
  guide.className = 'guideLink'
  loading.append(retry, guide)
})
