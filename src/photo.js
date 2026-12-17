import { translatePage, t as tr } from './i18n.js'
import controls from './photo.html?raw'
import './photo.css'
import { clamp } from './physics.js'

// Keep the pause dialog open below this one, including during image encoding.
export function photoMode(canvas, invalidate, draw) {
  const $ = (id) => document.getElementById(id)
  document.body.insertAdjacentHTML('beforeend', controls)
  const dialog = $('photo')
  translatePage(dialog)
  dialog.querySelector('.dismiss').onclick = () => dialog.close()
  const hint = $('photoHint')
  const pointers = new Map()
  let view
  function reset() {
    view = { azimuth: 0, elevation: 0.16, zoom: 1 }
    hint.textContent = matchMedia('(pointer: coarse)').matches
      ? tr('Dra for å rotere · Klyp for å zoome')
      : tr('Dra eller bruk piltastene · Rull for å zoome')
    invalidate()
  }
  function adjust(x, y, zoom = 1) {
    view.azimuth += x
    view.elevation = clamp(view.elevation + y, -0.7, 1.45)
    view.zoom = clamp(view.zoom * zoom, 0.4, 2.4)
    hint.textContent = ''
    invalidate()
  }
  $('photoMode').onclick = () => {
    reset()
    dialog.showModal()
  }
  dialog.onclose = () => {
    pointers.clear()
    dialog.classList.remove('dragging')
    invalidate()
  }
  $('photoReset').onclick = reset
  $('photoOut').onclick = () => adjust(0, 0, 1 / 1.2)
  $('photoIn').onclick = () => adjust(0, 0, 1.2)
  dialog.onkeydown = (e) => {
    if (e.altKey || e.metaKey || e.ctrlKey) return
    switch (e.key) {
      case 'ArrowLeft':
        adjust(-0.08, 0)
        break
      case 'ArrowRight':
        adjust(0.08, 0)
        break
      case 'ArrowUp':
        adjust(0, 0.06)
        break
      case 'ArrowDown':
        adjust(0, -0.06)
        break
      case '+':
      case '=':
        adjust(0, 0, 1.08)
        break
      case '-':
        adjust(0, 0, 1 / 1.08)
        break
      case 'r':
        reset()
        break
      default:
        return
    }
    e.preventDefault()
  }
  dialog.onwheel = (e) => {
    e.preventDefault()
    adjust(0, 0, Math.exp(-e.deltaY * (e.deltaMode ? 0.06 : 0.0015)))
  }
  dialog.onpointerdown = (e) => {
    if (e.target.closest('button') || e.button !== 0 || pointers.size >= 2) return
    pointers.set(e.pointerId, e)
    dialog.setPointerCapture(e.pointerId)
    dialog.classList.add('dragging')
  }
  dialog.onlostpointercapture = (e) => {
    pointers.delete(e.pointerId)
    if (!pointers.size) dialog.classList.remove('dragging')
  }
  dialog.onpointermove = (e) => {
    const prev = pointers.get(e.pointerId)
    if (!prev) return
    pointers.set(e.pointerId, e)
    if (pointers.size === 1) {
      adjust(((e.clientX - prev.clientX) * 5) / innerWidth, ((e.clientY - prev.clientY) * 2) / innerHeight)
    } else {
      const other = [...pointers.values()].find((p) => p !== e)
      const gap = (p) => Math.max(1, Math.hypot(other.clientX - p.clientX, other.clientY - p.clientY))
      adjust(0, 0, gap(e) / gap(prev))
    }
  }
  $('photoSave').onclick = () => {
    // Read the WebGL buffer in the same task as the draw, without preserving it during gameplay.
    draw()
    canvas.toBlob((blob) => {
      if (!blob) {
        hint.textContent = tr('Kunne ikke lagre bildet. Prøv igjen.')
        return
      }
      const link = document.createElement('a')
      link.href = URL.createObjectURL(blob)
      link.download = 'Lommehopp-' + Date.now() + '.png'
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 30000)
      hint.textContent = tr('Nedlasting startet')
    })
  }
  return () => (dialog.open ? view : null)
}
