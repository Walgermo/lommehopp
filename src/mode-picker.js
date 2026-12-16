// Keep the header's links as the single navigation path, including its
// one-use audio handoff. The downhill start is already loaded behind us.
export function modePicker(dialog, links, quietMotion, showStart) {
  const cards = [...dialog.querySelectorAll('button')]
  const clips = cards.map((card, i) => {
    const link = links[i]
    card.querySelector('strong').prepend(link.querySelector('svg').cloneNode(true))
    card.onclick = () => {
      if (link.hasAttribute('aria-current')) dialog.close()
      else link.click()
    }
    return {
      video: card.querySelector('video'),
      base: '/modus/' + card.dataset.preview,
    }
  })

  function updateClips() {
    const still = quietMotion.matches || navigator.connection?.saveData
    for (const { video, base } of clips) {
      if (!dialog.open || still) {
        if (video.hasAttribute('src')) {
          video.removeAttribute('src')
          video.load()
        }
      } else if (document.hidden) {
        video.pause()
      } else {
        if (!video.src) video.src = base + '.mp4'
        video.muted = true
        // Keep the poster on screen if autoplay is restricted.
        video.play().catch(() => {})
      }
    }
  }

  dialog.onkeydown = (event) => {
    const dir = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key]
    if (dir) {
      event.preventDefault()
      cards[(cards.indexOf(document.activeElement) + dir + cards.length) % cards.length].focus()
    } else if (event.repeat && ['Enter', ' '].includes(event.key)) event.preventDefault()
  }
  dialog.onclose = () => {
    document.removeEventListener('visibilitychange', updateClips)
    quietMotion.removeEventListener('change', updateClips)
    updateClips()
    showStart()
  }
  return () => {
    for (const { video, base } of clips) video.poster = base + '.webp'
    dialog.showModal()
    document.addEventListener('visibilitychange', updateClips)
    quietMotion.addEventListener('change', updateClips)
    updateClips()
  }
}
