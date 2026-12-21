import { t as tr } from '../i18n.js'
import { createGear, parts } from './equipment.js'
import { workshop } from './workshop.js'
import { createShell } from '../core/shell.js'
import { debugEnabled } from '../debug-api.js'

import { starter, normalizeOutfit, palette as allColors, tabs } from '../wardrobe.js'

const colors = [
  tr('Flammerød'),
  tr('Solgul'),
  tr('Kremhvit'),
  tr('Granskog'),
  tr('Kobolt'),
  tr('Fiolett'),
  tr('Bringebær'),
  tr('Marineblå'),
  tr('Nordlys'),
  tr('Midnatt'),
  tr('Gull'),
]
export function mountStudio(scope, { sounds, loadModels, game }) {
  const $ = (id) => scope.getElementById(id)
  const palette = game ? allColors : allColors.slice(0, 8)
  const canvas = $('toy'),
    panel = $('viewport'),
    bodies = [tr('Moderne'), tr('Klassiker'), tr('Alpinist')]
  const icons = ['shirt', 'helmet', 'eye', 'bulb', 'gloves', 'boots', 'bindings', 'ski']
  let studioRig,
    dirty = true,
    prior = null
  let current = starter(),
    tab = 'suit',
    history = [],
    slots = [null, null, null],
    local = true,
    timer,
    gear
  const key = 'lommehopp-skistue-demo-v2'
  function index(x, n) {
    return Number.isInteger(x) && x >= 0 && x < n
  }
  function decode(v) {
    if (Array.isArray(v) && v.length === 7 && v.every((x, i) => index(x, i < 4 ? 3 : 8))) {
      const obj = starter()
      ;[obj.body, obj.suit, obj.head, obj.skis, obj.colors.suit, obj.colors.head, obj.colors.skis] = v
      return obj
    }
    const outfit = normalizeOutfit(v)
    if (!outfit || !tabs.every((k) => index(outfit.colors[k], palette.length))) return null
    return outfit
  }
  if (!game)
    try {
      const data = JSON.parse(localStorage.getItem(key) ?? localStorage.getItem('lommehopp-skistue-demo-v1'))
      if (Array.isArray(data) && data.length === 3) slots = data.map(decode)
    } catch {
      local = false
    }
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
  function note(text) {
    clearTimeout(timer)
    $('message').textContent = text
    timer = setTimeout(() => ($('message').textContent = ''), 2300)
  }
  function persist() {
    if (game) {
      local = game.saveSlots(slots)
      return
    }
    try {
      localStorage.setItem(key, JSON.stringify(slots))
    } catch {
      local = false
    }
  }
  function shelf(save) {
    $('shelfTitle').textContent = save ? tr('Velg hylleplass') : tr('Mine hoppere')
    $('shelfDesc').textContent = save
      ? tr('Velg hvilken hopper du vil erstatte.')
      : local
        ? game
          ? tr('Velg en hopper for å bygge videre.')
          : tr('Lagret i denne nettleseren. Velg en hopper for å bygge videre.')
        : tr('Hopperne beholdes til du lukker fanen.')
    $('slots').replaceChildren()
    slots.forEach((v, i) => {
      const line = document.createElement('div'),
        b = document.createElement('button')
      if (v) {
        for (const c of [v.colors.suit, v.colors.head, v.colors.skis]) {
          const mark = document.createElement('i')
          mark.style.background = palette[c]
          b.append(mark)
        }
        b.append('  ' + (i + 1) + ' · ' + bodies[v.body])
        b.onclick = () => {
          if (save) write(i)
          else change(game ? game.playable(v) : structuredClone(v))
          $('shelf').close()
        }
        if (!save) {
          const del = document.createElement('button')
          del.textContent = tr('Slett')
          del.onclick = () => {
            if (del.textContent === tr('Slett')) {
              del.textContent = tr('Sikker?')
              return
            }
            slots[i] = null
            persist()
            refresh()
            shelf(false)
          }
          line.append(del)
        }
      } else {
        b.textContent = tr('Plass ') + (i + 1) + tr(' · Ledig')
        b.disabled = true
      }
      line.prepend(b)
      $('slots').append(line)
    })
    if (!$('shelf').open) $('shelf').showModal()
  }
  function write(i) {
    sounds?.save()
    slots[i] = structuredClone(current)
    persist()
    refresh()
    note(local ? tr('Lagret på plass ') + (i + 1) : tr('Lagret i denne fanen'))
  }
  $('show').onclick = () => shelf(false)
  $('keep').onclick = () => {
    const found = slots.findIndex((v) => v && same(v, current))
    if (found >= 0) return note(tr('Allerede på plass ') + (found + 1))
    const i = slots.indexOf(null)
    if (i < 0) shelf(true)
    else write(i)
  }
  $('close').onclick = () => $('shelf').close()
  function change(next) {
    $('message').textContent = ''
    if (same(current, next)) return
    history.push(current)
    if (history.length > 50) history.shift()
    current = next
    refresh()
  }
  $('undo').onclick = () => {
    if (history.length) {
      current = history.pop()
      refresh()
    }
  }
  $('mix').onclick = () => {
    const next = starter()
    const choices = palette.map((_, i) => i).filter((i) => !game || game.available(i))
    for (const k of ['body', ...tabs]) {
      next[k] = Math.floor(Math.random() * parts[k].choices.length)
      if (k !== 'body') next.colors[k] = choices[Math.floor(Math.random() * choices.length)]
    }
    change(next)
  }
  function pick(k, i) {
    change({ ...current, [k]: i })
  }
  function buttons(id, items, init) {
    for (const [i, item] of items.entries()) {
      const b = document.createElement('button')
      init(b, item, i)
      $(id).append(b)
    }
  }
  Array.from($('bodies').children).forEach((b, i) => (b.onclick = () => pick('body', i)))
  buttons('tabs', tabs, (b, k, i) => {
    b.innerHTML = '<svg><use href="#' + icons[i] + '"/></svg>' + parts[k].label
    b.onclick = () => {
      tab = k
      refresh()
    }
  })
  buttons('styles', [0, 1, 2], (b, i) => {
    b.onclick = () => pick(tab, i)
  })
  buttons('colors', palette, (b, color, i) => {
    b.style.setProperty('--tone', color)
    b.title = colors[i]
    b.setAttribute('aria-label', colors[i])
    b.innerHTML = '<svg><use href="#tick"/></svg>'
    if ([1, 2].includes(i)) b.firstChild.style.color = '#122644'
    b.onclick = () => change({ ...current, colors: { ...current.colors, [tab]: i } })
  })
  function refresh() {
    for (const [key, value] of [
      ['bodies', current.body],
      ['tabs', tabs.indexOf(tab)],
      ['styles', current[tab]],
      ['colors', current.colors[tab]],
    ])
      Array.from($(key).children).forEach((el, i) => el.setAttribute('aria-pressed', i === value))
    Array.from($('styles').children).forEach((el, i) => (el.textContent = parts[tab].choices[i]))
    $('type').textContent = parts[tab].label
    $('colorName').textContent = colors[current.colors[tab]]
    $('undo').disabled = !history.length
    $('count').textContent = slots.filter(Boolean).length + ' / 3'
    $('colors').inert =
      (tab === 'lamp' && !current.lamp) || (tab === 'goggles' && !current.goggles && current.head === 1)
    if ($('colors').inert) $('colorName').textContent = tab === 'lamp' ? tr('Velg en lykt') : tr('Velg briller')
    if (gear) {
      if (prior !== current) {
        gear.apply(current)
        studioRig.traverse((m) => {
          if (m.isMesh) m.castShadow = true
        })
        prior = current
        dirty = true
      }
    } else {
      $('fallback').src = $('bodies').children[current.body].firstChild.src
      $('fallback').alt = bodies[current.body]
    }
  }
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const pointers = new Map()
  const maxZoom = 2.1
  let angle = -2.09,
    zoom = 1,
    targetZoom = 1,
    spin = !reduced.matches,
    lit = true,
    press = 0,
    hold = 0
  function motor(on) {
    spin = on
    const b = $('motor')
    b.toggleAttribute('data-spinning', on)
    b.title = on ? tr('Stopp rotasjonen') : tr('Start rotasjonen')
    b.setAttribute('aria-label', b.title)
    hold = 0
  }
  motor(spin)
  reduced.onchange = () => motor(!reduced.matches)
  $('motor').onclick = () => {
    press = 0.15
    motor(!spin)
  }
  $('light').onclick = () => {
    lit = !lit
    $('light').setAttribute('aria-pressed', lit)
  }
  $('try').onclick = () => {
    gear?.test()
    dirty = true
    hold = 2
  }
  function turn(delta) {
    if (Math.floor(angle * 5) !== Math.floor((angle + delta) * 5)) sounds?.detent()
    angle += delta
    hold = 2.5
  }
  $('prev').onclick = () => turn(-Math.PI / 4)
  $('next').onclick = () => turn(Math.PI / 4)
  function zoomTo(value) {
    targetZoom = Math.max(1, Math.min(maxZoom, value))
    const b = $('zoom')
    b.toggleAttribute('data-active', targetZoom > 1)
    b.title = targetZoom > 1 ? tr('Nullstill zoom') : tr('Zoom inn')
    b.setAttribute('aria-label', b.title)
    hold = 2.5
  }
  $('zoom').onclick = () => zoomTo(targetZoom > 1 ? 1 : maxZoom)
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault()
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? canvas.clientHeight : 1
      zoomTo(targetZoom * Math.exp(-e.deltaY * unit * (e.ctrlKey ? 0.01 : 0.002)))
    },
    { passive: false },
  )
  function gap() {
    const [a, b] = pointers.values()
    return Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY))
  }
  canvas.onpointerdown = (e) => {
    if (e.button !== 0 || pointers.size >= 2) return
    pointers.set(e.pointerId, e)
    canvas.setPointerCapture(e.pointerId)
  }
  canvas.onpointermove = (e) => {
    const last = pointers.get(e.pointerId)
    if (!last) return
    const before = pointers.size === 2 ? gap() : 0
    pointers.set(e.pointerId, e)
    if (before) zoomTo((targetZoom * gap()) / before)
    else turn(((e.clientX - last.clientX) * 6.3) / panel.clientWidth)
  }
  canvas.onpointerup =
    canvas.onpointercancel =
    canvas.onlostpointercapture =
      (e) => {
        pointers.delete(e.pointerId)
      }
  canvas.onkeydown = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') turn(e.key === 'ArrowLeft' ? -0.17 : 0.17)
    else if (e.key === '+' || e.key === '=') zoomTo(targetZoom + 0.25)
    else if (e.key === '-') zoomTo(targetZoom - 0.25)
    else if (e.key === '0') zoomTo(1)
    else return
    e.preventDefault()
  }
  let renderer, render, view
  let t = 0,
    visible = true
  // The shared mode shell (src/core/shell.js) runs the bench's loop at most
  // every 30 ms (15 ms standalone) while the panel is on screen and open.
  const shell = createShell(
    {
      name: 'skistua',
      load: studio,
      fail(e) {
        console.error(e)
        $('fallback').hidden = false
        canvas.hidden = true
        for (const el of scope.querySelectorAll('.spin,#tools,#motor,#zoom')) el.style.display = 'none'
        note(tr('3D krever WebGL 2. Viser grunnmodell.'))
      },
      pre: () => !visible || $('shelf').open || (game && $('presets').open),
      throttle: () => (game ? 30 : 15),
      render: (alpha, dt) => frame(dt),
    },
    { canvas, maxDelta: 0.05, autoStart: false },
  )
  // Named scenes (?debug=1) while the bench is open: the turntable held at
  // fixed angles and zoom, drawn once. __GAME__ returns to the game on close.
  const benchScenes = { front: [0, 1], turned: [-2.09, 1], side: [Math.PI / 2, 1], close: [-0.4, maxZoom] }
  let gameDebug
  function installBenchDebug() {
    if (!game || !shell.loaded || !debugEnabled()) return
    gameDebug ??= window.__GAME__
    shell.installDebug({
      state: () => ({ angle, zoom, spin, lit, outfit: current, playMode: 'workshop' }),
      scenes: Object.keys(benchScenes),
      setScene(name) {
        if (!Object.hasOwn(benchScenes, name)) throw Error(name)
        motor(false)
        angle = benchScenes[name][0]
        zoom = targetZoom = benchScenes[name][1]
        hold = press = 0
        render(0, angle, false, false, lit, t, true, zoom)
        return { state: name, angle, zoom }
      },
    })
  }
  async function studio() {
    const [models, built] = await Promise.all([loadModels(), workshop(canvas, $('motor'))])
    view = built
    renderer = view.renderer
    render = view.render
    shell.host = view.host
    studioRig = view.rig
    gear = createGear(models, view.rig, palette, sounds?.land)
    refresh()
    await view.prewarm()
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
    }).observe(canvas)
  }
  function frame(dt) {
    hold = Math.max(0, hold - dt)
    press = Math.max(0, press - dt)
    if (!reduced.matches) t += dt
    if (spin && !hold && !pointers.size) angle -= (dt * Math.PI) / 18
    zoom += (targetZoom - zoom) * (1 - Math.exp(-18 * dt))
    if (reduced.matches || Math.abs(targetZoom - zoom) < 0.001) zoom = targetZoom
    const moving = gear.update(dt, t)
    render(dt, angle, spin, press > 0 || $('motor').matches(':active'), lit, t, dirty || moving, zoom)
    dirty = moving
    if (location.hash === '#inspect') {
      const info = renderer.info
      window.__THREE_GAME_DIAGNOSTICS__ = {
        renderer: { calls: info.render.calls, triangles: info.render.triangles, ...info.memory },
        angle,
        zoom,
        spin,
        moving,
        lit,
        t,
      }
    }
  }
  function open() {
    if (game) {
      zoomTo(1)
      zoom = 1
      hold = 0
      sounds?.enter()
      const state = game.read()
      scope.querySelector('.editor').scrollTop = 0
      slots = state.slots
      current = state.current
      tab = 'suit'
      history = []
      $('message').textContent = ''
      for (const [i, b] of Array.from($('colors').children).entries()) b.hidden = !game.available(i)
      if (shell.loaded) shell.start()
      installBenchDebug()
    }
    refresh()
  }
  open()
  shell.boot().then(() => {
    if (!shell.loaded || (game && !game.dialog.open)) return
    shell.start()
    installBenchDebug()
  })

  return {
    open,
    current: () => current,
    close() {
      pointers.clear()
      if ($('shelf').open) $('shelf').close()
      shell.stop()
      if (gameDebug) window.__GAME__ = gameDebug
      gameDebug = null
      // Release the drawing buffer, retain one context for future visits.
      renderer?.setSize(1, 1, false)
    },
  }
}
