import { decimal, t, translatePage } from '../i18n.js'
import './map.css'
import { inletBuoys } from './inlets.js'

// The atlas uses the same coordinates as the simulation. Stretch across the
// slope to separate nearby lines, keep downhill distance linear from start to sea.
function relief(course) {
  const base = document.createElement('canvas')
  const w = (base.width = 144),
    h = (base.height = 440)
  const dx = (course.width * 2) / w,
    ds = course.length / h
  const ctx = base.getContext('2d')
  const pixels = ctx.createImageData(w, h)
  const heights = new Float32Array(w)
  for (let j = 0; j < h; j++) {
    let prev
    for (let i = 0; i < w; i++) {
      const x = i * dx - course.width,
        s = j * ds
      const y = course.height(x, s)
      const cross = i ? (y - prev) / dx : 0
      const grade = j ? (heights[i] - y) / ds : 0
      const contour = j && Math.floor(heights[i] / 15) !== Math.floor(y / 15)
      const rim = Math.max(0, Math.abs(x) / course.width - 0.84)
      const shade = Math.max(0, Math.min(155, 14 + 74 * cross + 43 * grade + 380 * rim + (contour ? 26 : 0)))
      const surface = course.surface(x, s)
      const blue = surface === 'ice' ? 90 : surface === 'powder' ? -12 : 0
      const offset = (j * w + i) * 4
      pixels.data[offset] = 249 - shade - blue
      pixels.data[offset + 1] = 255 - shade * 0.77 - blue * 0.32
      pixels.data[offset + 2] = 255 - shade * 0.46
      pixels.data[offset + 3] = 255
      prev = heights[i] = y
    }
  }
  ctx.putImageData(pixels, 0, 0)
  return base
}

function drawTerrain(course, image, w, h, x, y, dpr) {
  const layer = document.createElement('canvas')
  layer.width = Math.round(w * dpr)
  layer.height = Math.round(h * dpr)
  const c = layer.getContext('2d')
  c.scale(dpr, dpr)
  c.fillStyle = '#175577'
  c.fillRect(0, 0, w, h)
  const top = y(0),
    shore = y(course.length)
  c.drawImage(image, 0, top, w, shore - top)
  const sea = c.createLinearGradient(0, shore, 0, h)
  sea.addColorStop(0, '#7ad9ef')
  sea.addColorStop(0.25, '#298cb5')
  sea.addColorStop(1, '#123f62')
  c.fillStyle = sea
  c.fillRect(0, shore, w, h - shore)
  c.fillStyle = '#c9f6ff'
  c.beginPath()
  c.moveTo(0, shore)
  for (let px = -course.width; px <= course.width; px += 0.5) c.lineTo(x(px), y(course.iceEdge(px)))
  c.lineTo(w, shore)
  c.fill()
  c.fillStyle = '#ec391b'
  for (const buoy of inletBuoys(course)) {
    c.beginPath()
    c.arc(x(buoy.x), y(buoy.s), 2, 0, Math.PI * 2)
    c.fill()
  }
  for (const o of course.obstacles) {
    const a = x(o.x),
      b = y(o.s),
      r = Math.max(1.6, (o.r * w) / (course.width * 2))
    if (o.type === 'pine') {
      c.fillStyle = '#1d545b'
      c.beginPath()
      c.moveTo(a, b - 3)
      c.lineTo(a - 2, b + 2)
      c.lineTo(a + 2, b + 2)
      c.fill()
    } else if (o.type === 'rock') {
      c.fillStyle = '#47617d'
      c.beginPath()
      c.ellipse(a, b, r, r * 0.7, 0, 0, Math.PI * 2)
      c.fill()
    } else if (o.type === 'cabin') {
      c.fillStyle = '#923932'
      c.fillRect(a - r, b - 2, 2 * r, 5)
      c.fillStyle = '#fff'
      c.fillRect(a - r, b - 2, 2 * r, 2)
    } else if (o.type !== 'dock') {
      c.fillStyle = '#75533e'
      c.fillRect(a - r, b, 2 * r, 1.5)
    }
  }
  for (const dock of course.docks) {
    c.fillStyle = '#744932'
    c.fillRect(x(dock.x - dock.w / 2), y(dock.s), (dock.w * w) / (2 * course.width), shore - y(dock.s) + 2)
  }
  c.strokeStyle = '#c0472c'
  c.setLineDash([3, 2])
  c.lineWidth = 1.6
  for (const d of course.drops) {
    c.beginPath()
    c.moveTo(x(d.x - d.w), y(d.s))
    c.lineTo(x(d.x + d.w), y(d.s))
    c.stroke()
  }
  c.font = '700 11px Barlow, sans-serif'
  c.textBaseline = 'middle'
  c.textAlign = 'center'
  c.fillStyle = 'white'
  c.fillText('START', w / 2, top / 2)
  c.fillText(t('FJORDEN'), w / 2, h - 10)
  c.textAlign = 'left'
  if (h > 310)
    for (const [s, title] of [
      [80, t('Høyfjell')],
      [350, t('Skredterreng')],
      [600, t('Skog')],
      [800, t('Bygd')],
    ]) {
      c.fillStyle = '#102743c9'
      c.fillRect(0, y(s) - 8, c.measureText(title).width + 13, 16)
      c.fillStyle = '#fff'
      c.fillText(title, 5, y(s))
    }
  return layer
}

function spot(r) {
  if (r.dnf) return t('Brutt')
  if (r.finish != null) return (r.finish / 1000).toFixed(2).replace('.', decimal) + ' s'
  if (r.fall) return t('Fall')
  return Math.round(r.s) + ' m'
}

function rank(a, b) {
  if (!!a.dnf !== !!b.dnf) return a.dnf ? 1 : -1
  if (a.finish != null || b.finish != null) return (a.finish ?? Infinity) - (b.finish ?? Infinity)
  return b.s - a.s
}

export function createMap(container, onSelect) {
  const wrap = document.createElement('div')
  wrap.className = 'rushAtlas'
  wrap.innerHTML =
    '<canvas aria-hidden="true"></canvas><section><strong>Følg løper</strong><div role="group" aria-label="Velg en løper på kartet"></div></section>'
  translatePage(wrap)
  const auto = document.createElement('button')
  auto.className = 'autoCamera'
  auto.textContent = t('Automatisk kamera')
  auto.onclick = () => onSelect(null)
  wrap.querySelector('section').append(auto)
  container.append(wrap)
  const canvas = wrap.querySelector('canvas'),
    list = wrap.querySelector('[role=group]')
  const c = canvas.getContext('2d')
  const trails = new Map(),
    buttons = new Map()
  let seed,
    round,
    phase,
    time,
    image,
    terrain,
    targets = []
  canvas.onclick = (e) => {
    const box = canvas.getBoundingClientRect()
    let id,
      best = 24
    for (const p of targets) {
      const dist = Math.hypot(e.clientX - box.left - p.x, e.clientY - box.top - p.y)
      if (dist <= best) {
        id = p.id
        best = dist
      }
    }
    if (id != null) onSelect(id)
  }

  function standings(riders, focusId) {
    const focused = list.contains(document.activeElement) ? document.activeElement : null
    for (const [id, button] of buttons)
      if (!trails.has(id)) {
        button.remove()
        buttons.delete(id)
      }
    for (const [i, r] of riders.entries()) {
      let btn = buttons.get(r.id)
      if (!btn) {
        btn = document.createElement('button')
        btn.type = 'button'
        btn.innerHTML = '<i></i><span></span><small></small>'
        const id = r.id
        btn.onclick = () => onSelect(id)
        buttons.set(r.id, btn)
      }
      const text = [String(i + 1), r.name, spot(r)]
      for (let j = 0; j < 3; j++)
        if (btn.children[j].textContent !== text[j]) btn.children[j].textContent = text[j]
      btn.style.setProperty('--dot', r.color)
      btn.setAttribute('aria-pressed', r.id === focusId)
      if (list.children[i] !== btn) list.insertBefore(btn, list.children[i] ?? null)
    }
    if (focused?.isConnected && focused !== document.activeElement) focused.focus({ preventScroll: true })
  }
  function update(course, state, focusId, canDirect = false) {
    auto.hidden = !canDirect
    if (seed !== course.seed) image = terrain = null
    if (
      seed !== course.seed ||
      round !== state.round ||
      time > state.time ||
      (state.phase === 'race' && phase !== 'race')
    )
      trails.clear()
    seed = course.seed
    round = state.round
    phase = state.phase
    time = state.time
    const riders = state.riders
    for (const id of trails.keys()) if (!riders.some((r) => r.id === id)) trails.delete(id)
    for (const r of riders) {
      if (!trails.has(r.id)) trails.set(r.id, [])
      const points = trails.get(r.id),
        last = points.at(-1)
      if (!last || Math.hypot(r.x - last.x, r.s - last.s) > 4) {
        points.push({ x: r.x, s: r.s })
        if (points.length > 500) points.shift()
      }
    }
    if (container.hidden || !canvas.clientWidth || !canvas.clientHeight) return
    const w = canvas.clientWidth,
      h = canvas.clientHeight,
      dpr = Math.min(2, window.devicePixelRatio)
    const x = (a) => w * (0.5 + a / (2 * course.width))
    const y = (s) => 23 + Math.min(s / course.length, 1.045) * (h - 56)
    if (!terrain || canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      image ??= relief(course)
      terrain = drawTerrain(course, image, w, h, x, y, dpr)
      canvas.width = terrain.width
      canvas.height = terrain.height
      c.scale(dpr, dpr)
    }
    c.drawImage(terrain, 0, 0, w, h)
    const sorted = [...riders].sort(rank)
    if (sorted.length && !list.children.length) list.textContent = ''
    standings(sorted, focusId)
    if (!sorted.length) {
      targets = []
      list.textContent = t('Venter på start')
      return
    }
    c.lineWidth = 1.5
    for (const f of state.slides) {
      c.fillStyle = '#f8892dac'
      c.strokeStyle = '#b33912'
      c.beginPath()
      c.arc(x(f.x), y(f.s), Math.max(4, x(f.r) - x(0)), 0, Math.PI * 2)
      c.fill()
      c.stroke()
    }
    targets = sorted.map((r, i) => ({ x: x(r.x), y: y(r.s), id: r.id, r, number: i + 1 }))
    targets.sort((a, b) => +(a.id === focusId) - +(b.id === focusId))
    for (const p of targets) {
      c.beginPath()
      for (const q of trails.get(p.id)) c.lineTo(x(q.x), y(q.s))
      c.lineTo(p.x, p.y)
      c.lineWidth = p.id === focusId ? 5 : 3
      c.strokeStyle = '#ffffffa0'
      c.stroke()
      c.lineWidth -= 2
      c.strokeStyle = p.r.color
      c.stroke()
    }
    c.textBaseline = 'middle'
    c.textAlign = 'center'
    c.font = '700 12px Barlow, sans-serif'
    for (const p of targets) {
      const chosen = p.id === focusId
      const a = Math.max(12, Math.min(w - 12, p.x))
      p.x = a
      c.beginPath()
      c.arc(a, p.y, chosen ? 10 : 8, 0, Math.PI * 2)
      c.strokeStyle = chosen ? '#102743' : '#fff'
      c.lineWidth = chosen ? 8 : 5
      c.stroke()
      c.strokeStyle = p.r.color
      c.lineWidth = chosen ? 5 : 3
      c.stroke()
      c.fillStyle = chosen ? '#fff' : '#102743'
      c.fill()
      c.fillStyle = chosen ? '#102743' : '#fff'
      c.fillText(p.r.fall && p.r.finish == null ? '×' : p.number, a, p.y)
    }
  }
  return {
    update,
    dispose() {
      wrap.remove()
      buttons.clear()
      trails.clear()
      image = terrain = null
    },
  }
}
