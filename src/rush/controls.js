// Each pointer owns one control. Releasing a jump never clears a held turn.
export function bindControls(onChange, enabled) {
  const pointers = new Map(),
    keys = new Set()
  const buttons = [...document.querySelectorAll('[data-key]')]
  const names = buttons.map((b) => b.dataset.key)
  const has = (k) => keys.has(k) || [...pointers.values()].includes(k)
  function read(jump = false) {
    return {
      steer: Number(has('ArrowRight')) - Number(has('ArrowLeft')),
      tilt: Number(has('ArrowDown')) - Number(has('ArrowUp')),
      jump,
    }
  }
  function notify(pressed) {
    for (const b of buttons) b.classList.toggle('active', has(b.dataset.key))
    onChange(read(pressed === 'Space'))
  }
  function reset() {
    pointers.clear()
    keys.clear()
    notify()
  }
  window.addEventListener('keydown', (e) => {
    if (!names.includes(e.code) || !enabled()) return
    e.preventDefault()
    if (e.repeat) return
    keys.add(e.code)
    notify(e.code)
  })
  window.addEventListener('keyup', (e) => {
    if (keys.delete(e.code)) notify()
  })
  window.addEventListener('blur', reset)
  document.addEventListener('visibilitychange', reset)
  for (const button of buttons) {
    button.onpointerdown = (e) => {
      if (!enabled()) return
      e.preventDefault()
      button.setPointerCapture(e.pointerId)
      pointers.set(e.pointerId, button.dataset.key)
      notify(button.dataset.key)
    }
    button.onlostpointercapture =
      button.onpointercancel =
      button.onpointerup =
        (e) => {
          if (pointers.delete(e.pointerId)) notify()
        }
    button.oncontextmenu = (e) => e.preventDefault()
  }
  return { reset, read }
}
