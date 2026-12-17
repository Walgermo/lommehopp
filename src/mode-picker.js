import { t as tr } from './i18n.js'
// The downhill start is already loaded behind the picker. Other modes use
// the game menu links or point directly to a standalone game.
export function modePicker(dialog, links, quietMotion, showStart, showWelcome) {
  const cards = [...dialog.querySelectorAll('[data-preview]:enabled, #pickerRush:not([hidden])')]
  const boards = [...dialog.querySelectorAll('[data-leaders]:not([hidden])')]
  const builder = dialog.querySelector('#pickerBuilder')
  const extras = [...boards, builder, dialog.querySelector('#pickerProfile')]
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
  // the new control underneath it. Never delay keyboard or distant clicks.
  dialog.addEventListener(
    'click',
    (event) => {
      if (!opening || !event.detail) return
      const { clientX, clientY, timeStamp } = opening
      opening = null
      if (
        event.timeStamp - timeStamp < 320 &&
        Math.hypot(event.clientX - clientX, event.clientY - clientY) < 32
      ) {
        event.preventDefault()
        event.stopPropagation()
      }
    },
    true,
  )

  const clips = cards.map((card, i) => {
    const title = card.querySelector('strong')
    const link = card.dataset.href ? null : links[i]
    if (link) title.prepend(link.querySelector('svg').cloneNode(true))
    card.onclick = () => {
      if (pending) return
      if (link?.hasAttribute('aria-current')) {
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
          if (link) link.click()
          else location.assign(card.dataset.href)
        }),
      )
    }
    return {
      video: card.querySelector('video'),
      base: '/modus/' + card.dataset.preview,
    }
  }).filter(clip => clip.video)

  function updateClips() {
    const still = quietMotion.matches || navigator.connection?.saveData
    for (const { video, base } of clips) {
      if (!dialog.open || still) {
        if (video.hasAttribute('src')) {
          video.removeAttribute('src')
          video.load()
        }
      } else if (document.hidden || board.open || workshop.open || document.querySelector('#profileDialog[open], #emailDialog[open]')) {
        video.pause()
      } else {
        if (!video.src) video.src = base + '.mp4'
        video.muted = true
        // Keep the poster on screen if autoplay is restricted.
        video.play().catch(() => {})
      }
    }
  }

  for (const button of boards) {
    if (button.dataset.href) button.onclick = () => location.assign(button.dataset.href)
  }
  const board = document.getElementById('board')
  for (const overlay of [board, workshop]) {
    overlay.addEventListener('toggle', () => {
      if (dialog.open) updateClips()
    })
  }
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
      const items = boards.includes(document.activeElement) ? boards : [...cards, builder]
      const current = items.indexOf(document.activeElement)
      const twoColumns = cards[0].offsetTop !== cards[2].offsetTop
      const step = twoColumns && ['ArrowUp', 'ArrowDown'].includes(event.key) ? 2 : 1
      const index =
        current < 0 ? (dir > 0 ? 0 : items.length - 1) : (current + step * dir + items.length) % items.length
      if (!pending) items[index].focus()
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
