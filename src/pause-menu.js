import { modeShortcut } from './mode-shortcut.js'
import { language, t } from './i18n.js'
import './pause-menu.css'

const $ = (id) => document.getElementById(id)
const text = (nb, en) => (language === 'en' ? en : nb)
const modes = [
  ['race', 'Fjellside', 'fjellside', '/'],
  ['jump', 'Hoppbakke', 'hoppbakke', '/?hopp'],
  ['tur', 'Frikjøring', 'fri', '/?fri'],
  ['park', 'Triksparken', 'triksparken', '/triksparken.html'],
  ['pond', 'Vannsklie', 'vannsklie', '/vannsklie.html'],
  ['krasj', 'Krasj', 'krasj', '/krasj.html'],
]
if (typeof __RUSH_ENABLED__ !== 'undefined' && __RUSH_ENABLED__)
  modes.push(['rush', 'Fjordrush', 'fjordrush', '/fjordrush.html'])

const choose = text('Velg modus', 'Choose a mode')
function modeChoice(current, muted) {
  const dialog = document.createElement('dialog')
  modeShortcut($('brand') || $('home'), choose)
  dialog.id = 'pauseChoice'
  dialog.setAttribute('aria-labelledby', 'choiceTitle')
  dialog.innerHTML = `<div class="slopeTitle">
    <h2 id="choiceTitle">${choose}</h2>
    <button id="closeChoice" autofocus aria-label="${text('Tilbake', 'Back')}">×</button></div>
    <div class="slopeLinks"></div>`
  const grid = dialog.querySelector('.slopeLinks')
  for (const [id, title, image, href] of modes) {
    const link = document.createElement('a')
    link.style.setProperty('--course-image', 'url(/modus/' + image + '.webp)')
    link.textContent = t(title)
    link.href = href
    if (current === id) {
      link.setAttribute('aria-current', 'page')
      link.onclick = (e) => {
        e.preventDefault()
        dialog.close()
      }
    }
    grid.append(link)
  }
  const home = document.createElement('a')
  home.textContent = text('Hovedmeny', 'Main menu')
  home.href = '/#modus'
  grid.append(home)
  dialog.querySelector('button').onclick = () => dialog.close()
  // Let native dialog cancellation return focus to the opener without firing
  // the underlying game's Escape, photo or race shortcuts.
  dialog.onkeydown = (e) => e.stopPropagation()
  document.body.append(dialog)
  document.addEventListener('click', (e) => {
    if (!e.target.closest('[data-mode-choice]') || e.defaultPrevented) return
    e.preventDefault()
    for (const link of grid.children) {
      const handoff = link === home ? 'modus' : link.pathname === '/' || muted() ? 'fortsett' : ''
      link.hash = handoff + (muted() ? '-stille' : '')
    }
    dialog.showModal()
    dialog.scrollTop = 0
  })
}

// Solo touch HUDs keep restart next to pause. Each mode owns its restart
// rules, including practice sessions and creating a new scored run.
export function quickRetry(restart) {
  const button = document.createElement('button')
  button.id = 'quickRetry'
  button.title = text('Start på nytt', 'Restart')
  button.setAttribute('aria-label', button.title)
  button.innerHTML = '<svg aria-hidden="true"><use href="#redo"/></svg>'
  button.onclick = restart
  $('pause').before(button)
}

// Keep the original buttons as the only owners of sound, restart and resume.
// Every game retains its own pause and multiplayer timing rules.
export function bindPause(mode, muted, soundtrack) {
  const alpine = !!$('pauseOptions')
  const rush = mode === 'rush'
  const panel = $('pauseMenu') || $('paused') || $('settings')
  const title = panel.querySelector('h2')
  panel.classList.add('slopeMenu')
  const image = modes.find(([id]) => id === mode)?.[2] ?? 'fjordrush'
  panel.style.setProperty('--course-image', 'url(/modus/' + image + '.webp)')
  const top = document.createElement('div')
  top.className = 'slopeTitle'
  panel.prepend(top)
  top.append(title)
  const speaker = $('sound') || $('audio') || $('mute')
  const music = $('music')
  function toggle(id, name, icon, enabled, click) {
    const b = document.createElement('button')
    b.id = id
    b.setAttribute('aria-label', name)
    b.innerHTML = `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${icon}"/><path class="slash" d="M3 3l18 18"/></svg>`
    const sync = () => {
      const on = enabled()
      b.setAttribute('aria-pressed', on)
      b.title = name + ' · ' + (on ? text('På', 'On') : text('Av', 'Off'))
    }
    b.onclick = () => {
      click()
      sync()
    }
    top.append(b)
    return sync
  }
  const syncSound = toggle(
    'pauseSound',
    text('Lyd', 'Sound'),
    'M3 9h4l5-5v16l-5-5H3z M16 8q4 4 0 8M19 5q7 7 0 14',
    () => !muted(),
    () => speaker.click(),
  )
  const syncMusic = toggle(
    'pauseMusic',
    text('Musikk', 'Music'),
    'M9 17V6l11-3v12M9 10l11-3M9 17a3 3 0 1 1-6 0 3 3 0 1 1 6 0M20 15a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
    () => (rush ? soundtrack.musicEnabled : music.getAttribute('aria-pressed') === 'true'),
    () => (rush ? soundtrack.toggleMusic() : music.click()),
  )
  music?.addEventListener('click', () => queueMicrotask(syncMusic))
  speaker.addEventListener('click', () => queueMicrotask(syncSound))
  const resume = panel.querySelector('.primary')
  resume.autofocus = true
  if (alpine) {
    top.append($('pauseVisual'))
    const options = $('pauseOptions')
    panel.append(options)
    options.textContent = text('Meny og moduser', 'Menu and modes')
    options.removeAttribute('aria-label')
    panel.querySelector('.pauseTitle').remove()
  } else {
    if (mode === 'krasj') {
      resume.after($('restart'))
      const help = document.createElement('button')
      help.textContent = text('Slik spiller du', 'How to play')
      help.setAttribute('aria-haspopup', 'dialog')
      help.onclick = () => $('help').click()
      $('photoMode').after(help)
    }
    const switcher = document.createElement('button')
    switcher.id = 'pauseModes'
    switcher.textContent = choose
    switcher.dataset.modeChoice = ''
    switcher.setAttribute('aria-haspopup', 'dialog')
    switcher.setAttribute('aria-controls', 'pauseChoice')
    panel.querySelector('a[href^="/#modus"]')?.remove()
    panel.append(switcher)
  }
  if (!alpine) modeChoice(mode, muted)
  function refresh() {
    syncSound()
    syncMusic()
    panel.scrollTop = 0
    if (rush) {
      panel.querySelector('details').open = false
      $('pauseModes').hidden = !$('copyRoom').hidden
    }
  }
  if (panel instanceof HTMLDialogElement)
    panel.addEventListener('beforetoggle', (e) => {
      if (e.newState === 'open') refresh()
    })
  else
    panel.addEventListener('focusin', (e) => {
      if (e.target === resume) refresh()
    })
  refresh()
}
