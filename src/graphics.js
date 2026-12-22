import { t as tr } from './i18n.js'
import { storage } from './storage.js'

function preset(index, light, power, ambient, bounce, fill, haze, density, cloud, dusk, snow) {
  return Object.freeze({ index, light, power, ambient, bounce, fill, haze, density, cloud, dusk, snow })
}

/** Named weather looks. Callers read fields; do not unpack positional tuples. */
export const skies = {
  morgen: preset(2, 0xffa276, 4.35, 0xaab8f2, 0xe1c7e8, 1.86, 0xf3bca7, 0.012, 0, 1, 0),
  sol: preset(0, 0xffe4c6, 4.05, 0xa7caff, 0xd7e4ff, 1.94, 0xb5cee8, 0.0098, 0, 0, 0),
  skyet: preset(0, 0xf7faff, 0.54, 0xdbe6f5, 0xaec8db, 2.63, 0xc7d2dc, 0.016, 0.88, 0, 0),
  sno: preset(0, 0xffffff, 0.28, 0xd3e3f4, 0xb4c7db, 2.52, 0xc4d6e7, 0.029, 1, 0, 1),
  blaatime: preset(3, 0xffad96, 0.11, 0x869aea, 0xa48ab1, 1.32, 0x8e96c6, 0.013, 0.16, -1, 0),
  natt: preset(1, 0xb3d2ff, 0.78, 0x7594db, 0x809dcc, 0.62, 0x2c4572, 0.0098, 0, 0, 0),
}
export const tiers = ['ytelse', 'kvalitet', 'ultra']

const FEATURES_OFF = Object.freeze({
  cutoutCoverage: false,
  ao: null,
  sunCascades: 0,
  sunMapSize: 0,
  sunReach: 'near',
  tracedLight: null,
  bloom: false,
  msaa: false,
  transientDepth: false,
})

/**
 * Realism building blocks per tier (src/gpu/cutout.js, screen-ao.js,
 * sun-shadow.js, bloom.js). Ytelse keeps every one off so its shaders and passes stay
 * exactly as they were.
 *
 * @param {number|string} tier index into `tiers` or its name
 * @param {{ mobile?: boolean, search?: string }} [options]
 */
export function renderFeatures(tier, { mobile = false, search = '' } = {}) {
  const t = typeof tier === 'string' ? tiers.indexOf(tier) : tier
  if (!(t > 0)) return FEATURES_OFF
  const ultra = t >= 2
  // ?realism=-ao,-cutout,-cascades,-traced,-bloom,-msaa,-transient switches single features off for A/B captures.
  const off = new Set(
    (new URLSearchParams(search).get('realism') ?? '')
      .split(',')
      .filter((k) => k.startsWith('-'))
      .map((k) => k.slice(1)),
  )
  const f = {
    // Alpha-to-coverage cut-outs where the scene target is multisampled.
    cutoutCoverage: true,
    // Half-resolution ambient occlusion from the packed view-Z, applied to
    // indirect light in the next frame's lit pass.
    // Radius in world units (metres): reaches from a boot or a ski to the
    // snow around it and from a trunk to the needles above.
    ao: Object.freeze({
      directions: ultra ? 4 : 3,
      steps: ultra ? 3 : 2,
      radius: 1.1,
      strength: ultra ? 2.1 : 2,
    }),
    // Cascaded sun shadows: a tight near cascade for contact sharpness, a
    // middle one so trees 10–30 units out are sharper than the old single map.
    sunCascades: 3,
    sunMapSize: ultra ? 2048 : mobile ? 1536 : 2048,
    sunReach: ultra ? 'far' : 'near',
    // Traced light (src/gpu/traced-light): far sun shadows beyond the
    // cascades, sky visibility and snow bounce, traced against the course's
    // height chart and kept between frames. The chart window follows the
    // rider; `budgetMs` of a frame goes to tracing the next window.
    tracedLight: Object.freeze({
      texel: 0.25,
      rays: ultra ? 16 : 12,
      stride: 4,
      width: 96,
      length: ultra ? 352 : 288,
      // Measured on an M5 Pro: a window is 340–500 ms of CPU. The window
      // reaches about 220 units ahead, so nothing is urgent: 1 ms a frame.
      budgetMs: mobile ? 0.5 : 1,
      firstBudgetMs: 10,
    }),
    // Threshold-free HDR bloom (src/gpu/bloom.js) on every pipeline tier.
    bloom: true,
    // 4× MSAA in the alpine lens's scene target, with its depth in tile memory only.
    msaa: true,
    transientDepth: true,
  }
  if (off.has('cutout')) f.cutoutCoverage = false
  if (off.has('ao')) f.ao = null
  if (off.has('cascades')) f.sunCascades = 0
  if (off.has('traced')) f.tracedLight = null
  // -traced-sun, -traced-sky, -traced-bounce leave single parts of it out.
  else if (['traced-sun', 'traced-sky', 'traced-bounce'].some((k) => off.has(k)))
    f.tracedLight = Object.freeze({
      ...f.tracedLight,
      parts: Object.freeze({
        sun: !off.has('traced-sun'),
        sky: !off.has('traced-sky'),
        bounce: !off.has('traced-bounce'),
      }),
    })
  if (off.has('bloom')) f.bloom = false
  if (off.has('msaa')) f.msaa = false
  if (off.has('transient')) f.transientDepth = false
  return Object.freeze(f)
}

/** Current page query for `renderFeatures`; empty outside a browser. */
export const pageSearch = () => (typeof location === 'undefined' ? '' : location.search)

export function skyPreset(name) {
  return Object.hasOwn(skies, name) ? skies[name] : skies.sol
}

/**
 * URL + storage weather name. `light` is stored as `night` or a sky key.
 *
 * @param {string|URLSearchParams} search
 * @param {string|null|undefined} storedLight
 */
export function resolveWeatherName(search, storedLight) {
  const params = search instanceof URLSearchParams ? search : new URLSearchParams(search)
  const weather = params.has('natt')
    ? 'natt'
    : params.has('dag')
      ? 'sol'
      : params.get('vaer') || (storedLight === 'night' ? 'natt' : storedLight)
  return Object.hasOwn(skies, weather) ? weather : 'sol'
}

export function graphics(scene) {
  const byId = (id) => document.getElementById(id)
  const menu = byId('graphics'),
    moon = byId('skySwitch')
  const params = new URLSearchParams(location.search)
  const choices = menu.querySelectorAll('[data-sky],[data-tier]')
  const stored = storage.getItem('light')
  let previous = 'sol'
  let weather = resolveWeatherName(params, stored)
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
