import './mode-shortcut.css'

// Preserve the logo's full home link. The shortcut opens the same chooser as
// Pause and stays out of the controls during runs and online room sessions.
export function modeShortcut(brand, label) {
  if (!brand) return
  const button = document.createElement('button')
  button.id = 'modeShortcut'
  button.type = 'button'
  button.dataset.modeChoice = ''
  button.setAttribute('aria-haspopup', 'dialog')
  button.setAttribute('aria-controls', 'pauseChoice')
  button.setAttribute('aria-label', label)
  button.title = label
  button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">
    <rect x="3" y="3" width="7" height="7" rx="1.5"/>
    <rect x="14" y="3" width="7" height="7" rx="1.5"/>
    <rect x="3" y="14" width="7" height="7" rx="1.5"/>
    <rect x="14" y="14" width="7" height="7" rx="1.5"/>
  </svg><span></span>`
  button.lastElementChild.textContent = label
  brand.after(button)
}
