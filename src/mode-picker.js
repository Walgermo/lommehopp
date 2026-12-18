import { t as tr } from './i18n.js'
// The downhill start is already loaded behind the picker. Other modes use
// the game menu links, including the current mute preference for standalone games.
export function modePicker(dialog, links, quietMotion, showStart, showWelcome) {
  const cards = [...dialog.querySelectorAll('[data-preview]:enabled:not([hidden])')]
  const builder = dialog.querySelector('#pickerBuilder')
  const extras = [builder, dialog.querySelector('#pickerProfile')]
  const workshop = document.getElementById('collection')
  const back = dialog.querySelector('#modeBack')
  const status = dialog.querySelector('#modeStatus')
  let opening, pending, timeout

  function clearPending() {
    clearTimeout(timeout)
    pending?.removeAttribute('aria-busy')
    pending = null
    for (const button of extras) button.disabled = false
    for (const button of [back, ...cards]) button.removeAttribute('aria-disabled')
    status.textContent = ''
  }

  // The welcome screen is one large button. A second tap can land on
  // the new control underneath it. Loading previews can stretch a native
  // double tap past the fallback window for browsers that reset click counts.
  dialog.addEventListener(
    'click',
    (event) => {
      if (!opening || !event.detail) return
      const { clientX, clientY, timeStamp } = opening
      opening = null
      if (
        (event.detail > 1 || event.timeStamp - timeStamp < 320) &&
        Math.hypot(event.clientX - clientX, event.clientY - clientY) < 32
      ) {
        event.preventDefault()
        event.stopPropagation()
      }
    },
    true,
  )

  cards.forEach((card, i) => {
    if (card === builder) return
    const title = card.querySelector('strong')
    const link = card.dataset.link ? document.getElementById(card.dataset.link) : links[i]
    title.prepend(link.querySelector('svg').cloneNode(true))
    card.onclick = () => {
      if (pending) return
      if (link.hasAttribute('aria-current')) {
        dialog.close('start')
        return
      }
      pending = card
      for (const button of extras) button.disabled = true
      card.setAttribute('aria-busy', 'true')
      for (const button of [back, ...cards]) button.setAttribute('aria-disabled', 'true')
      status.textContent = tr('Laster ') + title.textContent.trim() + ' …'
      // Paint the selected mode before WebKit suspends the outgoing page.
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (pending !== card) return
          // A cancelled navigation may never fire pagehide. Let the player retry.
          timeout = setTimeout(clearPending, 10000)
          link.click()
        }),
      )
    }
  })

  const clips = cards.map((card) => ({
    video: card.querySelector('video'),
    base: '/modus/' + card.dataset.preview,
  }))

  function updateClips() {
    const still = quietMotion.matches || navigator.connection?.saveData
    for (const { video, base } of clips) {
      if (!dialog.open || still) {
        if (video.hasAttribute('src')) {
          video.removeAttribute('src')
          video.load()
        }
      } else if (document.hidden || workshop.open || document.querySelector('#profileDialog[open], #emailDialog[open]')) {
        video.pause()
      } else {
        if (!video.src) video.src = base + '.mp4'
        video.muted = true
        // Keep the poster on screen if autoplay is restricted.
        video.play().catch(() => {})
      }
    }
  }

  workshop.addEventListener('toggle', () => {
    if (dialog.open) updateClips()
  })
  document.addEventListener('toggle', (event) => {
    if (dialog.open && ['emailDialog', 'profileDialog'].includes(event.target.id)) updateClips()
  }, true)
  back.onclick = () => {
    if (!pending) dialog.close()
  }
  dialog.oncancel = (event) => {
    if (pending) event.preventDefault()
  }
  dialog.onkeydown = (event) => {
    const dir = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key]
    if (dir) {
      event.preventDefault()
      const current = cards.indexOf(document.activeElement)
      const columns = cards.findIndex((card) => card.offsetTop !== cards[0].offsetTop)
      let index = current < 0 ? (dir > 0 ? 0 : cards.length - 1) : (current + dir + cards.length) % cards.length
      if (current >= 0 && columns > 0 && ['ArrowUp', 'ArrowDown'].includes(event.key)) {
        // Builder spans the last row when all six games are available.
        const rows = Math.ceil(cards.length / columns)
        const row = (Math.floor(current / columns) + dir + rows) % rows
        index = Math.min(row * columns + (current % columns), cards.length - 1)
      }
      if (!pending) cards[index].focus()
    } else if (event.repeat && ['Enter', ' '].includes(event.key)) event.preventDefault()
  }
  dialog.onclose = () => {
    document.removeEventListener('visibilitychange', updateClips)
    quietMotion.removeEventListener('change', updateClips)
    window.removeEventListener('pagehide', clearPending)
    updateClips()
    if (dialog.returnValue === 'start') showStart()
    else showWelcome()
  }
  return (event) => {
    opening = event?.detail ? event : null
    dialog.returnValue = ''
    for (const { video, base } of clips) video.poster = base + '.webp'
    dialog.showModal()
    document.addEventListener('visibilitychange', updateClips)
    quietMotion.addEventListener('change', updateClips)
    window.addEventListener('pagehide', clearPending)
    updateClips()
  }
}
