import { ghostPosition } from './trial-ui.js'
import { intervals } from './trial.js'
import { METRE } from '../physics.js'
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
  c.beginPath()
  for (let s = 0; s <= course.length; s += 2) c.lineTo(x(course.line(s)), y(s))
  c.strokeStyle = '#183f6caa'
  c.lineWidth = 1.5
  c.setLineDash([4, 3])
  c.stroke()
  c.setLineDash([])
  for (const o of course.obstacles) {
    if (o.bridge) continue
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
    } else if (o.type === 'flask' || o.type === 'mug') {
      c.fillStyle = o.type === 'flask' ? '#08786e' : '#dc3b21'
      c.fillRect(a - 2, b - 2, 4, 4)
    } else if (o.type !== 'dock') {
      c.fillStyle = '#75533e'
      c.fillRect(a - r, b, 2 * r, 1.5)
    }
  }
  const rest = course.picnic
  c.fillStyle = '#ff7900'
  c.strokeStyle = '#743600'
  c.lineWidth = 1
  c.beginPath()
  c.arc(x(rest.x), y(rest.s), 4, 0, Math.PI * 2)
  c.fill()
  c.stroke()
  for (const g of course.glades) {
    c.beginPath()
    c.moveTo(x(g.startX), y(g.start))
    const mid = y((g.start + g.entry) / 2)
    c.bezierCurveTo(x(g.startX), mid, x(g.x), mid, x(g.x), y(g.entry))
    c.lineTo(x(g.x), y(g.exit))
    const end = x(course.line(g.s + 85))
    c.bezierCurveTo(x(g.x), y(g.s + 48), end, y(g.s + 48), end, y(g.s + 85))
    c.lineWidth = 3.8
    c.strokeStyle = '#efffff'
    c.stroke()
    c.lineWidth = 2
    c.strokeStyle = '#008e98'
    c.stroke()
    if (g.covered) {
      c.fillStyle = '#a43c28'
      for (const side of [-1, 1]) c.fillRect(x(g.x) + side * 3 - 1, y(g.entry), 2, y(g.exit) - y(g.entry))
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
  c.setLineDash([])
  function jump(ramp, color) {
    const a = x(ramp.x), b = y(ramp.s)
    c.fillStyle = color
    c.beginPath()
    c.moveTo(a - 3, b - 2)
    c.lineTo(a + 3, b - 2)
    c.lineTo(a, b + 3)
    c.fill()
  }
  for (const ramp of course.ramps) jump(ramp, '#a75814')
  for (const deck of course.decks) {
    if (!deck.rail) {
      jump(deck, '#a75814')
      continue
    }
    const a = x(deck.x), b = y(deck.s)
    const length = Math.max(5, y(deck.s + deck.length) - b)
    c.fillStyle = '#102743'
    c.fillRect(a - 2, b, 4, length)
    c.fillStyle = '#def9ff'
    c.fillRect(a - 0.5, b, 1, length)
    jump(deck.ramp, '#fd361c')
  }
  for (const o of course.sections) {
    const u = x(o.x), v = y(o.s)
    const gate = o.kind === 'gate'
    c.strokeStyle = '#102743'
    c.fillStyle = gate ? '#ffcd38' : '#fa482c'
    c.lineWidth = 1
    c.beginPath()
    if (gate) {
      c.moveTo(u - 6, v - 3)
      c.lineTo(u, v)
      c.lineTo(u + 6, v - 3)
      c.lineTo(u + 6, v)
      c.lineTo(u, v + 3)
      c.lineTo(u - 6, v)
      c.closePath()
    } else if (o.kind === 'spinner') {
      c.arc(u, v, 4, 0, 2 * Math.PI)
    } else {
      for (const side of [-1, 1]) c.rect(u + side * 5 - 2, v - 3, 4, 6)
    }
    c.fill()
    c.stroke()
  }
  c.font = '700 11px Barlow, sans-serif'
  c.textBaseline = 'middle'
  c.textAlign = 'center'
  c.fillStyle = 'white'
  c.fillText('START', w / 2, top / 2)
  c.fillText(t('FJORDEN'), w / 2, h - 10)
  c.textAlign = 'left'
  if (h > 310 && w >= 184)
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
  return Math.round(r.s * METRE) + ' m'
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
  const section = wrap.querySelector('section')
  const heading = section.querySelector('strong')
  const guide = document.createElement('div')
  guide.className = 'trialGuide'
  guide.innerHTML = '<p>Gul port gir fart</p><p>Snarvei</p><p>Hinder</p><p>Beste spor</p>'
  translatePage(guide)
  section.append(guide, auto)
  container.append(wrap)
  const canvas = wrap.querySelector('canvas'),
    list = wrap.querySelector('[role=group]')
  const c = canvas.getContext('2d')
  const trails = new Map(),
    buttons = new Map()
  let seed,
    layout,
    round,
    phase,
    time,
    image,
    terrain,
    targets = []
  canvas.onclick = (e) => {
    if (!guide.hidden) return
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
  function update(course, state, focusId, canDirect = false, trial = null) {
    auto.hidden = !canDirect
    if (seed !== course.seed || layout !== course.layout) image = terrain = null
    layout = course.layout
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
    const title = trial ? t('Løypekart') : t('Følg løper')
    if (heading.textContent !== title) heading.textContent = title
    list.hidden = !!trial
    guide.hidden = !trial
    if (trial) {
      guide.lastElementChild.hidden = !trial.best
      if (trial.best) {
        const line = trial.best.line
        c.save()
        c.strokeStyle = '#6628b8'
        c.lineWidth = 2
        c.setLineDash([5, 3])
        c.beginPath()
        const from = trial.practice ? trial.practice.sector * intervals / 3 : 0
        const to = trial.practice ? from + intervals / 3 : intervals
        for (let i = from; i <= to; i++) c.lineTo(x(line[i] / 100), y(course.length * i / intervals))
        c.stroke()
        // Show the alternative gate or open-water lead alongside the
        // reference line. Resolved targets disappear once crossed.
        if (trial.alternate === null) {
          const { index, x: aim } = trial.goal
          c.setLineDash([])
          c.beginPath()
          c.arc(x(aim), y(course.length * index / intervals), 7, 0, 2 * Math.PI)
          c.strokeStyle = '#073557'
          c.lineWidth = 5
          c.stroke()
          c.strokeStyle = '#ffda70'
          c.lineWidth = 3
          c.stroke()
        }
        if (trial.practice) {
          const at = ghostPosition(trial)
          const i = Math.floor(at)
          const lateral = line[i] + ((line[i + 1] ?? line[i]) - line[i]) * (at - i)
          c.beginPath()
          c.fillStyle = '#742bea'
          c.arc(x(lateral / 100), y(course.length * at / intervals), 6, 0, 2 * Math.PI)
          c.fill()
        }
        c.restore()
      }
    } else standings(sorted, focusId)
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
