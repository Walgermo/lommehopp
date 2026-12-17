// A shallow snow bed on the glass. Keep snow off the reading area and
// update only the front dialog, including when the race itself is paused.
export function winterMenus() {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)')
  let front,
    canvas,
    ctx,
    flakes,
    bed,
    w,
    h,
    previous = 0,
    elapsed = 0
  // A single fan of snow crystals on arrival. Keep the centre clear
  // and use the existing canvas so the burst cannot intercept input.
  let crystals = [],
    burstAt = 0
  const margin = 17
  const jitter = () => Math.random() - 0.5
  const start = (d) => {
    canvas = d.querySelector('.rime')
    if (!canvas) {
      canvas = document.createElement('canvas')
      canvas.className = 'rime'
      canvas.setAttribute('aria-hidden', 'true')
      d.prepend(canvas)
    }
    front = d
    elapsed = 0
    canvas.style.height = '0px'
    w = d.clientWidth
    h = Math.max(d.scrollHeight, d.clientHeight)
    const scale = Math.min(2, devicePixelRatio)
    canvas.width = w * scale
    canvas.height = h * scale
    canvas.style.height = h + 'px'
    ctx = canvas.getContext('2d')
    ctx.scale(scale, scale)
    bed = Array.from(
      { length: w },
      (_, i) =>
        5 +
        3 * Math.sin(i * 0.064) +
        2 * Math.cos(i * 0.083) +
        1.85 * jitter() +
        9 * Math.exp(-Math.min(i, w - i) / 25),
    )
    flakes = Array.from({ length: Math.round(w * 0.27) }, () => ({
      x: Math.random() * w,
      y: Math.random() * h,
      phase: jitter() * 7,
      r: 0.54 + Math.random() ** 2 * 1.67,
      vy: 22 + 44 * Math.random(),
    }))
  }
  function drift(t) {
    ctx.clearRect(0, 0, w, h)
    // Wind-packed overhang along the top and loose powder at the sill.
    for (const top of [true, false]) {
      const y = top ? 0 : h,
        dir = top ? 1 : -1
      const grad = ctx.createLinearGradient(0, y, 0, y + dir * margin)
      grad.addColorStop(0, top ? '#fcffff' : '#aed2ed')
      grad.addColorStop(0.62, top ? '#e4f5ff' : '#f8fdff')
      grad.addColorStop(1, top ? '#b1d4ee' : '#ffffff')
      ctx.beginPath()
      ctx.moveTo(0, y)
      for (let i = 0; i < w; i++) {
        const depth = top
          ? 8 +
            3.8 * Math.sin(i * 0.036) +
            2.4 * Math.cos(i * 0.091) +
            0.19 * bed[w - 1 - i] +
            6 * Math.exp(-Math.min(i, w - i) / 33)
          : bed[i]
        ctx.lineTo(i, y + dir * depth)
      }
      ctx.lineTo(w, y)
      ctx.closePath()
      ctx.shadowColor = '#54779752'
      ctx.shadowBlur = 6
      ctx.shadowOffsetY = dir * 2
      ctx.fillStyle = grad
      ctx.fill()
      ctx.shadowColor = 'transparent'
      ctx.strokeStyle = top ? '#ffffffa8' : 'white'
      ctx.stroke()
    }
    if (crystals.length && !reduce.matches) {
      const sec = (performance.now() - burstAt) / 1000
      if (sec > 1.15) crystals = []
      ctx.save()
      for (const flake of crystals) {
        const age = sec - flake.delay
        if (age < 0 || age > 0.94) continue
        const x = (flake.side < 0 ? w : 0) + flake.side * (7 + age * flake.speed)
        const y = 10 + age * (age * 320 - flake.lift)
        ctx.globalAlpha = (1 - age / 0.94) ** 1.4
        ctx.fillStyle = flake.color
        ctx.beginPath()
        ctx.ellipse(x, y, flake.size, flake.size * 0.6, age * 7 + flake.delay * 25, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.restore()
    }
    for (const flake of flakes) {
      const f = flake
      const edge = Math.min(f.x, w - f.x)
      const rail = edge < margin
      ctx.fillStyle = rail ? '#fff' : '#ffffff88'
      ctx.beginPath()
      ctx.arc(f.x, f.y, f.r * (rail ? 1 : 0.76), 0, Math.PI * 2)
      ctx.fill()
      f.x = (w + f.x + t * (8 + Math.sin(elapsed * 1.7 + f.phase) * 12)) % w
      f.vy = Math.min(f.vy + 19 * t, 50 + f.r * 26)
      f.y += t * f.vy
      const k = Math.floor(f.x)
      if (f.y >= h - bed[k]) {
        // Settle and redistribute material down the sides of the mound.
        for (let i = Math.max(0, k - 5); i < Math.min(w, k + 6); i++) {
          const cap = 13 + 7 * Math.exp(-Math.min(i, w - i) / 36)
          bed[i] = Math.min(cap, bed[i] + f.r * 0.75 * Math.exp(-((i - k) ** 2) / 9))
        }
        f.y = -3
        f.vy = 25
        f.x = Math.random() * w
      }
    }
  }
  return (now) => {
    const d = document.querySelector('dialog[open]')
    if (!d) {
      front = null
      return
    }
    // Nested dialogs can occur in either DOM order.
    const visible = document.activeElement?.closest('dialog[open]') || d
    if (visible.id === 'gameMenu' || visible.id === 'pauseMenu') return
    if (visible.hasAttribute('data-burst')) {
      visible.removeAttribute('data-burst')
      const record = visible.classList.contains('record-run')
      burstAt = performance.now()
      crystals = reduce.matches
        ? []
        : Array.from({ length: record ? 62 : 38 }, (_, i) => ({
            side: i % 2 ? 1 : -1,
            delay: Math.random() * 0.15,
            speed: Math.random() * 105 + 12,
            lift: Math.random() * 150 - 98,
            size: Math.random() * 3 + 1.5,
            color: i % 3 === 0 ? '#fff' : record ? '#ffb526' : '#61b2ef',
          }))
    } else if (visible.id !== 'results') crystals = []
    if (visible !== front || visible.clientWidth !== w || visible.scrollHeight !== h) {
      start(visible)
      drift(0)
      previous = now
    } else if (!reduce.matches && now - previous > 32) {
      const dt = Math.min(0.08, (now - previous) / 1000)
      elapsed += dt
      drift(dt)
      previous = now
    }
  }
}
