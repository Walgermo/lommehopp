import { HZ, LENGTH, SECOND, center, obstacles, width } from './physics.js'
import { sample, sectorTimes } from './fjell-lines.js'
import { language, decimal } from './i18n.js'

const text = (nb, en) => (language === 'nb' ? nb : en)
export const time = (ms) => (ms / 1000).toFixed(3).replace('.', decimal) + ' s'
const signed = (gap) => (gap > 0 ? '+' : gap < 0 ? '−' : '') + Math.abs(gap) + ' ms'

// Sync both lines to the sector entry. A fast opening can't mask a slower turn.
function review(current, best, section, opponent, marks) {
  const duration = Math.max(sectorTimes(current)[section], best ? sectorTimes(best)[section] : 0)
  const dialog = document.createElement('dialog')
  dialog.className = 'fjell-panel'
  dialog.setAttribute('aria-labelledby', 'fjell-title')
  dialog.innerHTML = `
    <button class="x" aria-label="${text('Lukk', 'Close')}">×</button>
    <h2 id="fjell-title">${text('Sektor', 'Sector')} ${section + 1}</h2>
    <div class="fjell-key"><b>${text('Du', 'You')} · ${time(sectorTimes(current)[section])}</b>
    ${best ? '<b>' + opponent + ' · ' + time(sectorTimes(best)[section]) + '</b>' : ''}</div>
    <canvas width="900" height="456" role="img" aria-label="${text('Spor i bakken', 'Line down the slope')}"></canvas>
    <div class="fjell-controls">
      <button></button>
      <input type="range" min="0" max="${duration}" value="0" aria-label="${text('Tid', 'Time')}" />
    </div>`
  document.body.append(dialog)
  const canvas = dialog.querySelector('canvas')
  const ctx = canvas.getContext('2d')
  const slider = dialog.querySelector('input')
  const toggle = dialog.querySelector('.fjell-controls button')
  const origin = (section * LENGTH) / 3
  const X = (s) => 24 + ((s - origin) * 852) / (LENGTH / 3)
  const Y = (x) => 228 + x * 6.2
  const backdrop = document.createElement('canvas')
  backdrop.width = canvas.width
  backdrop.height = canvas.height
  const bg = backdrop.getContext('2d')
  bg.fillStyle = '#bed6e7'
  bg.fillRect(0, 0, 900, 456)
  bg.fillStyle = '#f1f8ff'
  bg.beginPath()
  for (let i = -5; i <= 145; i++) bg.lineTo(X(origin + i), Y(center(origin + i) - width(origin + i)))
  for (let i = 145; i >= -5; i--) bg.lineTo(X(origin + i), Y(center(origin + i) + width(origin + i)))
  bg.fill()
  for (const [x, s, kind, radius] of obstacles) {
    bg.beginPath()
    bg.fillStyle = kind === 'pine' ? '#256060' : '#657592'
    bg.arc(X(s), Y(x), Math.max(5, radius * 6), 0, Math.PI * 2)
    bg.fill()
  }
  for (const s of [origin, origin + 140]) bg.fillRect(X(s), 0, 2, 456)
  // The same opening the rider had to pass, numbered in race order.
  for (const [i, mark] of marks.entries()) {
    if (mark.s < origin || mark.s >= origin + LENGTH / 3) continue
    const x = X(mark.s)
    bg.fillStyle = '#a33b08'
    bg.font = '700 28px Barlow, sans-serif'
    bg.textAlign = 'center'
    if (!mark.height) bg.fillText(i + 1, x, Y(mark.x) - 42)
    bg.fillRect(x - 4, Y(mark.x - mark.radius) - 17, 8, 17)
    bg.fillRect(x - 4, Y(mark.x + mark.radius), 8, 17)
  }
  const paths = []
  for (const run of [best, current]) {
    if (!run) continue
    const begin = run.splits[section - 1] || 0
    const end = run.splits[section]
    const point = (ms) => sample(run, (ms * HZ) / (SECOND * 1000), [])
    const color = run === best ? '#0073bc' : '#e12f21'
    const path = new Path2D()
    for (let ms = begin; ms <= end; ms += 6) {
      const [x, s] = point(ms)
      path.lineTo(X(s), Y(x))
    }
    bg.strokeStyle = color
    bg.lineWidth = run === best ? 8 : 4
    bg.stroke(path)
    paths.push((elapsed) => {
      const [x, s] = point(Math.min(end, begin + elapsed))
      ctx.beginPath()
      ctx.fillStyle = color
      ctx.strokeStyle = 'white'
      ctx.lineWidth = 3
      ctx.arc(X(s), Y(x), run === best ? 19 : 12, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
    })
  }
  let frame,
    playing = false,
    start
  function draw(ms) {
    ctx.drawImage(backdrop, 0, 0)
    for (const paint of paths) paint(ms)
    slider.value = ms
    slider.ariaValueText = time(ms)
  }
  function play(on) {
    cancelAnimationFrame(frame)
    playing = on
    toggle.textContent = playing ? text('Pause', 'Pause') : text('Spill av', 'Play')
    if (!playing) return
    if (+slider.value >= duration) draw(0)
    start = performance.now() - +slider.value * 2
    frame = requestAnimationFrame(animate)
  }
  function animate(now) {
    const ms = Math.min(duration, Math.round((now - start) / 2))
    draw(ms)
    if (ms >= duration) play(false)
    else frame = requestAnimationFrame(animate)
  }
  toggle.onclick = () => play(!playing)
  slider.oninput = () => {
    play(false)
    draw(+slider.value)
  }
  dialog.querySelector('.x').onclick = () => dialog.close()
  dialog.onclose = () => {
    play(false)
    dialog.remove()
  }
  dialog.showModal()
  draw(0)
  play(!matchMedia('(prefers-reduced-motion: reduce)').matches)
}

export function sectors(panel, current, best, opponent = text('Rekord', 'Best'), marks = []) {
  const times = sectorTimes(current)
  if (!times[0]) return
  const reference = best && sectorTimes(best)
  const row = document.createElement('div')
  row.className = 'fjell-sectors'
  const label = document.createElement('small')
  label.textContent = reference
    ? text('Se sektor mot ', 'Replay sector vs ') + opponent
    : text('Se sektor', 'Replay sector')
  row.append(label)
  const gaps = times.map((ms, i) => (ms && reference ? ms - reference[i] : 0))
  const slow = Math.max(...gaps)
  times.forEach((ms, i) => {
    if (!ms) return
    const button = document.createElement('button')
    button.innerHTML = '▶ ' + (i + 1) + '<b>' + (reference ? signed(gaps[i]) : time(ms)) + '</b>'
    if (slow > 0 && gaps[i] === slow) button.className = 'lost'
    button.onclick = () => review(current, best, i, opponent, marks)
    row.append(button)
  })
  panel.append(row)
}
