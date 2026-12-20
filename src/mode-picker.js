import { t as tr } from './i18n.js'
// Hill selectors are built before the player can mute. Read the latest
// setting on activation, including when storage is blocked on this tab.
export function hillLink(link, destination) {
  const url = new URL(destination, location.href)
  const options = new URLSearchParams(location.search)
  for (const key of ['renderer', 'grafikk', 'vaer']) {
    const value = options.get(key)
    if (value) url.searchParams.set(key, value)
  }
  url.hash = 'fortsett'
  link.href = url.href
  link.addEventListener('click', (event) => {
    if (!link.hasAttribute('href') || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
    link.hash = document.getElementById('audio').dataset.enabled === 'false' ? 'fortsett-stille' : 'fortsett'
  })
}

// The downhill start is already loaded behind the picker. Other modes use
// the game menu links, including the current mute preference for standalone games.
export function modePicker(dialog, links, quietMotion, showStart, showWelcome) {
  const cards = [...dialog.querySelectorAll('[data-preview]:enabled:not([hidden])')]
  const builder = dialog.querySelector('#pickerBuilder')
  const filter = dialog.querySelector('#modeFilter')
  const all = dialog.querySelector('#modeAll')
  const group = dialog.querySelector('#modeGroup')
  const extras = [builder, dialog.querySelector('#pickerProfile'), all, group]
  const workshop = document.getElementById('collection')
  const back = dialog.querySelector('#modeBack')
  const status = dialog.querySelector('#modeStatus')
  let opening, pending, timeout, shownAt
  const grid = dialog.querySelector('.modes')
  const multiplayer = [
    ['krasj', '1–4 spillere', '2–4 spillere', 'Nettspill og privat cup.'],
    ['fjordrush', '1–12 spillere', '2–12 spillere', 'Nettspill og delt skjerm.'],
  ].map(([id, solo, party, hint]) => {
    const card = grid.querySelector('[data-preview="' + id + '"]')
    const copy = card.querySelector('span').lastChild
    return { card, solo, party, hint, copy, original: copy.data }
  })
  let visible = cards
  function selectGroup(on) {
    if (pending) return
    grid.classList.toggle('groupOnly', on)
    all.setAttribute('aria-pressed', !on)
    group.setAttribute('aria-pressed', on)
    visible = on ? multiplayer.map((m) => m.card) : cards
    for (const card of cards) card.hidden = !visible.includes(card)
    for (const m of multiplayer) {
      m.card.querySelector('small').textContent = tr(on ? m.party : m.solo)
      m.copy.data = on ? tr(m.hint) : m.original
    }
    updateClips()
  }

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
      const { clientX, clientY } = opening
      opening = null
      if (
        (event.detail > 1 || event.timeStamp - shownAt < 320) &&
        Math.hypot(event.clientX - clientX, event.clientY - clientY) < 32
      ) {
        event.preventDefault()
        event.stopPropagation()
      }
    },
    true,
  )

  // A pinned daily challenge should follow the same sound and welcome
  // handoff as its card. Leave custom challenges and modified clicks alone.
  const pin = dialog.querySelector('#habitPinLink')
  const destinations = new Map()
  pin.onclick = (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || pin.hash || pin.origin !== location.origin) return
    const card = destinations.get(pin.pathname + pin.search)
    if (!card) return
    event.preventDefault()
    if (visible !== cards) selectGroup(false)
    card.click()
  }
  cards.forEach((card, i) => {
    if (card === builder) return
    const title = card.querySelector('strong')
    const link = card.dataset.link ? document.getElementById(card.dataset.link) : links[i]
    destinations.set(link.pathname + link.search, card)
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
          if (grid.classList.contains('groupOnly') && card.dataset.preview === 'krasj') {
            const url = new URL(link.href)
            url.searchParams.set('multiplayer', '1')
            location.assign(url)
          } else link.click()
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
      } else if (video.parentElement.hidden || document.hidden || workshop.open || document.querySelector('#profileDialog[open], #emailDialog[open]')) {
        video.pause()
      } else {
        if (!video.src) video.src = base + '.mp4'
        video.muted = true
        // Keep the poster on screen if autoplay is restricted.
        video.play().catch(() => {})
      }
    }
  }

  if (cards.includes(dialog.querySelector('#pickerRush'))) {
    filter.hidden = false
    all.onclick = () => selectGroup(false)
    group.onclick = () => selectGroup(true)
    selectGroup(false)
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
      if (filter.contains(event.target) && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
        const tab = event.target === all ? group : all
        tab.focus()
        tab.click()
        return
      }
      const cards = visible
      const current = cards.indexOf(document.activeElement)
      const columns = cards.findIndex((card) => card.offsetTop !== cards[0].offsetTop)
      let index = current < 0 ? (dir > 0 ? 0 : cards.length - 1) : (current + dir + cards.length) % cards.length
      if (current >= 0 && columns > 0 && ['ArrowUp', 'ArrowDown'].includes(event.key)) {
        // Builder spans the last row in builds without Fjordrush.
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
    if (visible !== cards) selectGroup(false)
    dialog.returnValue = ''
    for (const { video, base } of clips) video.poster = base + '.webp'
    dialog.showModal()
    // Include the cost of loading the menu on a busy phone. A second tap
    // queued before the cards first paint still belongs to the welcome screen.
    shownAt = performance.now()
    if (opening) requestAnimationFrame(() => {
      if (opening === event) shownAt = performance.now()
    })
    document.addEventListener('visibilitychange', updateClips)
    quietMotion.addEventListener('change', updateClips)
    window.addEventListener('pagehide', clearPending)
    updateClips()
  }
}
