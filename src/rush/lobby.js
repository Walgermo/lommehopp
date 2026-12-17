import { checkActivity } from './client.js'

// Camera controls only affect the preview. Practice, the countdown and the
// race all use the unmodified course, rider inputs and authoritative clock.
export function lobbyPreview(canvas, invalidate) {
  const shots = document.querySelectorAll('[data-shot]')
  let shot = 'start', angle = 0, pointer, origin, last = 0, seconds = 0
  function select(name) {
    shot = name
    angle = 0
    for (const item of shots) item.setAttribute('aria-pressed', item.dataset.shot === shot)
    invalidate()
  }
  for (const item of shots) item.onclick = () => select(item.dataset.shot)
  canvas.onpointerdown = event => {
    if (!event.isPrimary || event.button !== 0) return
    canvas.setPointerCapture(event.pointerId)
    pointer = event.pointerId
    origin = event.clientX - angle * canvas.clientWidth / 3
  }
  canvas.onpointermove = event => {
    if (event.pointerId !== pointer) return
    angle = Math.max(-1.3, Math.min(1.3, (event.clientX - origin) * 3 / canvas.clientWidth))
    invalidate()
  }
  canvas.onlostpointercapture = () => { pointer = null }
  return {
    reset: () => select('start'),
    sample(now, still, unchanged) {
      if (unchanged && (still || now - last < 1000 / 25)) return
      seconds += Math.min(0.1, (now - last) / 1000)
      last = now
      const time = still ? 0 : seconds
      return { shot, angle: angle + 0.35 * Math.sin(time * 0.24), time }
    },
  }
}

export function showActivity(stats) {
  const panel = document.getElementById('activity')
  for (const key of ['online', 'racing', 'today', 'week']) {
    document.getElementById(key).textContent = Number.isInteger(stats?.[key]) ? stats[key] : '–'
  }
  panel.classList.toggle('live', !!stats)
}

// Stop preview requests when there is an actual connection or the tab is hidden.
export function activityPreview() {
  let stop, timer
  function refresh() {
    clearTimeout(timer)
    stop?.()
    stop = null
    if (document.hidden || document.body.dataset.view !== 'entry') return
    showActivity(null)
    function poll() {
      try { stop = checkActivity(showActivity) } catch { showActivity(null) }
      timer = setTimeout(poll, 30000)
    }
    poll()
  }
  document.addEventListener('visibilitychange', refresh)
  window.addEventListener('pagehide', () => { clearTimeout(timer); stop?.() })
  refresh()
  return refresh
}
