import { t as tr } from './i18n.js'
import { storage } from './storage.js'
export const skies = {
  morgen: [2, 0xffa276, 4.35, 0xaab8f2, 0xe1c7e8, 1.86, 0xf3bca7, 0.012, 0, 1, 0],
  sol: [0, 0xffe4c6, 4.05, 0xa7caff, 0xd7e4ff, 1.94, 0xb5cee8, 0.0098, 0, 0, 0],
  skyet: [0, 0xf7faff, 0.54, 0xdbe6f5, 0xaec8db, 2.63, 0xc7d2dc, 0.016, 0.88, 0, 0],
  sno: [0, 0xffffff, 0.28, 0xd3e3f4, 0xb4c7db, 2.52, 0xc4d6e7, 0.029, 1, 0, 1],
  blaatime: [3, 0xffad96, 0.11, 0x869aea, 0xa48ab1, 1.32, 0x8e96c6, 0.013, 0.16, -1, 0],
  natt: [1, 0xb3d2ff, 0.78, 0x7594db, 0x809dcc, 0.62, 0x2c4572, 0.0098, 0, 0, 0],
}
export const tiers = ['ytelse', 'kvalitet', 'ultra']
export function graphics(scene) {
  const byId = (id) => document.getElementById(id)
  const menu = byId('graphics'),
    moon = byId('skySwitch')
  const params = new URLSearchParams(location.search)
  const choices = menu.querySelectorAll('[data-sky],[data-tier]')
  const stored = storage.getItem('light')
  let previous = 'sol'
  let weather = params.has('natt')
    ? 'natt'
    : params.has('dag')
      ? 'sol'
      : params.get('vaer') || (stored === 'night' ? 'natt' : stored)
  if (!Object.hasOwn(skies, weather)) weather = 'sol'
  let profile = params.get('grafikk') || storage.getItem('graphics')
  if (!tiers.includes(profile)) profile = scene.defaultTier
  function apply(update) {
    const n = weather === 'natt'
    scene.environment(weather, profile)
    document.body.classList.toggle('night', n || weather === 'blaatime')
    moon.setAttribute('aria-pressed', String(n))
    moon.title = n ? tr('Tilbake til dagslys') : tr('Kjør i måneskinn')
    if (!n) previous = weather
    for (const b of choices)
      b.setAttribute('aria-pressed', String(b.dataset.sky === weather || b.dataset.tier === profile))
    byId('qualityHint').textContent = [
      tr('Lavere oppløsning og enklere lys for jevn kjøring.'),
      tr('Myke skygger, lysstråler og lett bakgrunnsuskarphet.'),
      tr('Skarpere detaljer, flere lyssamplinger og fyldigere bokeh.'),
    ][tiers.indexOf(profile)]
    storage.setItem('graphics', profile)
    storage.setItem('light', n ? 'night' : weather)
    if (update) {
      menu.dispatchEvent(new Event('graphicschange'))
      const url = new URL(location.href)
      for (const k of ['dag', 'natt', 'vaer']) url.searchParams.delete(k)
      if (n) url.searchParams.set('natt', '1')
      else url.searchParams.set('vaer', weather)
      url.searchParams.set('grafikk', profile)
      history.replaceState(null, '', url)
    }
  }
  moon.onclick = () => {
    weather = weather === 'natt' ? previous : 'natt'
    apply(true)
  }
  for (const b of choices)
    b.onclick = () => {
      weather = b.dataset.sky || weather
      profile = b.dataset.tier || profile
      apply(true)
    }
  byId('visual').onclick = byId('pauseVisual').onclick = () => menu.showModal()
  apply(false)
}
