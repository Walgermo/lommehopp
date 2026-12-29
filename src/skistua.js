import { hasPatch } from './campaign/journey.js'
import { translatePage, language, t as tr } from './i18n.js'
import { models } from './models.js'
import { workshopModels } from './jumper.js'
import { storage, sessionOnly } from './storage.js'
import { bodies, dyes, starter, readWardrobe, saveWardrobe, wardrobeKey } from './wardrobe.js'
import { available, playable, playableWardrobe } from './wardrobe-play.js'
import { benchEffects } from './skistua/sound.js'
import { mountStudio } from './skistua/app.js'
import layout from './skistua/studio.html?raw'
import skin from './skistua/skin.css?inline'
import style from './skistua.css?inline'
import warm from './skistua/warm.webp'
import cool from './skistua/cool.webp'

function read() {
  const { model, color, outfit, slots } = playableWardrobe()
  const current = outfit ?? starter()
  if (!outfit) {
    current.body = Math.max(0, bodies.indexOf(model))
    current.head = model === 'classic' ? 1 : 0
    current.boots = current.body
    current.colors.suit = [0, 4, 3, 7][dyes.indexOf(color) + 1]
    if (color === models[model][2]) {
      current.colors.suit = { retro: 4, vintage: 7, gold: 1, nineties: 2 }[model] ?? 0
    }
    current.colors.head = current.colors.suit
  }
  return { slots, current }
}

function saveSlots(slots) {
  saveWardrobe({ ...readWardrobe(), slots })
  return !sessionOnly(wardrobeKey)
}

function originals(scope, dialog) {
  const $ = (id) => scope.getElementById(id)
  const panel = $('presets')
  let model, color
  function choose(type) {
    model = type
    const equipped = readWardrobe()
    const saved =
      equipped.model === model && !equipped.outfit ? equipped.color : storage.getItem('suit-' + model)
    const original = models[type][2]
    color = dyes.includes(saved) ? saved : original
    for (const b of $('models').children) b.setAttribute('aria-pressed', b.dataset.id === model)
    const buttons = [original, ...dyes].map((value, i) => {
      const b = document.createElement('button')
      b.style.setProperty('--dye', value)
      b.title = [tr('Originalfarge'), tr('Blå'), tr('Grønn'), tr('Svart')][i]
      b.setAttribute('aria-label', b.title)
      b.setAttribute('aria-pressed', value === color)
      b.onclick = () => {
        color = value
        for (const swatch of buttons) swatch.setAttribute('aria-pressed', swatch === b)
      }
      return b
    })
    $('dyes').replaceChildren(...buttons)
  }
  for (const [id, [name, desc]] of Object.entries(models)) {
    const b = document.createElement('button')
    b.dataset.id = id
    b.title = tr(desc)
    b.innerHTML = '<img src="/models/' + id + '.png" alt="">' + tr(name)
    b.onclick = () => choose(id)
    $('models').append(b)
  }
  $('originals').onclick = () => {
    choose(readWardrobe().model)
    panel.showModal()
  }
  $('dismiss').onclick = () => panel.close()
  $('useOriginal').onclick = () => {
    saveWardrobe({ model, color, slots: readWardrobe().slots })
    panel.close()
    dialog.close()
  }
}

// Isolate the bench's controls, SVG IDs and styles from the game HUD.
// No workshop image, shader or canvas is loaded until the first visit.
export function createWorkshop(dialog, output) {
  const scope = dialog.firstElementChild.attachShadow({ mode: 'open' })
  const $ = (id) => scope.getElementById(id)
  const patchLabel = language === 'nb' ? 'Postbud · Se postkort' : 'Mail carrier · See postcard'
  const header = `<header>
    <button id="backToGame"><svg><use href="#left"/></svg>Tilbake</button>
    <a hidden id="postPatch" class="postPatch" href="/fjellposten.html?card=1" aria-label="${patchLabel}">
      <img width="49" height="49" src="/postbud.svg" alt="">
    </a>
    <button id="originals" aria-haspopup="dialog">Originaler</button>
  </header>`
  scope.innerHTML =
    '<style>' +
    skin.replaceAll(':root', ':host') +
    style +
    '</style>' +
    layout
      .replace('@@header', header)
      .replace('data:image/webp;base64,@@warm', warm)
      .replace('data:image/webp;base64,@@cool', cool)
      .replace(
        /data:image\/png;base64,@@(hopper|classic|alpine)-png/g,
        (_, name) => '/models/' + (name === 'hopper' ? 'modern' : name) + '.png',
      ) +
    `<dialog id="presets" aria-labelledby="presetTitle">
      <button id="dismiss" aria-label="Tilbake til Skistua">×</button>
      <h2 id="presetTitle">Originaler</h2>
      <p>Alle hopperne har samme fysikk.</p>
      <div id="models" role="group" aria-label="Velg skihopper"></div>
      <div id="dyes" role="group" aria-label="Draktfarge"></div>
      <button class="play" id="useOriginal">Bruk hopper</button>
    </dialog>`
  $('keep').innerHTML = '<svg><use href="#save"/></svg>'
  $('keep').setAttribute('aria-label', tr('Lagre på hylla'))
  $('keep').title = tr('Lagre på hylla')
  $('keep').insertAdjacentHTML('afterend', '<button id="wear" class="play">Bruk hopper</button>')
  $('colorName').insertAdjacentHTML('afterend', '<span id="message" role="status"></span>')
  translatePage(scope)
  originals(scope, dialog)
  const refreshPatch = () => {
    $('postPatch').hidden = !hasPatch()
  }
  refreshPatch()
  dialog.addEventListener('toggle', refreshPatch)
  $('backToGame').focus({ preventScroll: true })
  const studio = mountStudio(scope, {
    loadModels: workshopModels,
    sounds: benchEffects($('studio'), output),
    game: { dialog, available, playable, read, saveSlots },
  })
  $('wear').onclick = () => {
    saveWardrobe({ ...readWardrobe(), outfit: playable(studio.current()) })
    dialog.close()
  }
  $('backToGame').onclick = () => dialog.close()
  dialog.addEventListener('close', () => {
    studio.close()
    $('presets').close()
  })
  return studio
}
