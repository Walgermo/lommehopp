import * as T from 'three/webgpu'
import { language } from './i18n.js'
import { storage } from './storage.js'
import { CHAIN_TICKS } from './freeride.js'
import { rewind, rewindTicks } from './fri-practice.js'
import './fri-coach.css'

const t = (nb, en) => (language === 'nb' ? nb : en)
const stride = 24
const practice = t('Øving · uranket', 'Practice · unranked')
const bestLine = t('Rekordspor', 'Best line')
const lastLine = t('Forrige spor', 'Last line')

function advice(r) {
  if (r.swept) return t('Rett opp skien når snøen løsner.', 'Flatten the ski as the snow breaks loose.')
  if (r.contact)
    return r.x < r.contact.hit[0]
      ? t('Start svingen mot venstre før steinen.', 'Start turning left before the rock.')
      : t('Start svingen mot høyre før steinen.', 'Start turning right before the rock.')
  if (r.lastSkill === 'air')
    return t('Skjær ut av landingen og passér tett på en stein.', 'Carve out of the landing and skim a rock.')
  return t(
    'Bytt mellom svinger, steinkanter og landinger for ×2.',
    'Mix turns, rock skims and landings for ×2.',
  )
}

// Sample once per ninth of a second. Keep one local trace, even when
// rerolling through many different mountains on a storage-limited phone.
function trace(frames) {
  const path = []
  for (let i = 0; i < frames.length; i += stride) {
    const { x, s } = frames[i]
    path.push(Math.round(x * 10), Math.round(s * 10))
  }
  return path
}

function drawTrack(ctx, path, run) {
  const anchor = Math.floor(run.tick / stride)
  ctx.clearRect(0, 0, 208, 128)
  ctx.beginPath()
  for (let i = Math.max(0, anchor - 24); i <= anchor + 45 && i * 2 < path.length; i++) {
    ctx.lineTo(104 + 4 * (path[i * 2] / 10 - run.x), 100 - 1.2 * (path[i * 2 + 1] / 10 - run.s))
  }
  ctx.strokeStyle = '#75e8ff'
  ctx.lineWidth = 5
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(104, 100, 7, 0, 2 * Math.PI)
  ctx.fillStyle = '#ff5533'
  ctx.fill()
  ctx.lineWidth = 3
  ctx.strokeStyle = 'white'
  ctx.stroke()
}

// A dashed line hugs the snow, including the ground under a previous jump.
// Reuse a short window of the recording regardless of how long the run was.
function snowGuide(height, mount) {
  const count = 48,
    steps = 4
  const geometry = new T.BufferGeometry()
  const positions = new T.BufferAttribute(new Float32Array(count * (steps + 1) * 6), 3)
  geometry.setAttribute('position', positions)
  const indices = []
  for (let i = 0; i < positions.count; i += 2) {
    if ((i / 2) % (steps + 1) !== steps) indices.push(i, i + 1, i + 2, i + 2, i + 1, i + 3)
  }
  geometry.setIndex(indices)
  const mesh = new T.Mesh(
    geometry,
    new T.MeshBasicMaterial({
      color: 0x008dc7,
      transparent: true,
      opacity: 0.64,
      depthWrite: false,
    }),
  )
  mesh.frustumCulled = false
  mesh.visible = false
  mount(mesh)
  let first = -1
  return (path, tick) => {
    mesh.visible = !!path
    if (!path) {
      first = -1
      return
    }
    const start = Math.max(0, Math.floor(tick / (stride * 16)) * 16 - 8)
    if (start === first) return
    first = start
    let n = 0
    for (let i = start * 2; i + 3 < path.length && n < positions.count; i += 2) {
      const x = path[i] / 10,
        s = path[i + 1] / 10
      const dx = (path[i + 2] / 10 - x) * 0.68,
        ds = (path[i + 3] / 10 - s) * 0.68
      for (let j = 0; j <= steps; j++) {
        const xx = x + (dx * j) / steps,
          ss = s + (ds * j) / steps
        positions.setXYZ(n++, xx - 0.12, height(xx - 0.12, ss) + 0.055, -ss)
        positions.setXYZ(n++, xx + 0.12, height(xx + 0.12, ss) + 0.055, -ss)
      }
    }
    geometry.setDrawRange(0, (n / (2 * (steps + 1))) * steps * 6)
    positions.needsUpdate = true
  }
}

export function freerideCoach(mountain, resumePractice, mount) {
  const panel = document.createElement('div')
  panel.id = 'fri-coach'
  const cue = document.createElement('p')
  const button = document.createElement('button')
  button.id = 'fri-rewind'
  panel.append(cue, button)
  document.getElementById('technique').after(panel)
  const map = document.createElement('canvas')
  map.width = 208
  map.height = 128
  map.id = 'fri-trace'
  map.hidden = true
  const ctx = map.getContext('2d')
  const lap = document.querySelector('#hud .lap')
  const bar = document.createElement('div')
  bar.id = 'fri-chain'
  bar.hidden = true
  const label = document.createElement('span')
  label.id = 'fri-track-label'
  label.hidden = true
  lap.append(bar, map, label)
  const toast = document.getElementById('cue')
  const fork =
    mountain.wind > 0
      ? t('← Pudder · Stup →', '← Powder · Drop →')
      : t('← Stup · Pudder →', '← Drop · Powder →')
  const key = 'freeride-line-' + mountain.version
  let guide,
    checkpoint,
    path,
    practising = false

  function result(frames, personal, replay, start) {
    panel.hidden = replay && !checkpoint
    if (panel.hidden) return
    const end = frames.at(-1)
    if (!replay && !practising) {
      checkpoint = rewind(frames, mountain, start)
      let saved
      try {
        saved = JSON.parse(storage.getItem(key))
      } catch {
        /* fall back to this line */
      }
      if (personal) {
        saved = { seed: mountain.seed, path: trace(frames) }
        storage.setItem(key, JSON.stringify(saved))
      }
      const best =
        saved?.seed === mountain.seed &&
        Array.isArray(saved.path) &&
        saved.path.length / 2 > checkpoint.run.tick / stride &&
        saved.path.every(Number.isFinite)
      path = best ? saved.path : trace(frames)
      map.ariaLabel = label.textContent = best ? bestLine : lastLine
      button.textContent =
        frames.length > rewindTicks
          ? t('Øv fra 5 s før · uranket', 'Rewind 5 s · unranked')
          : t('Øv fra start · uranket', 'Practise from start · unranked')
    }
    let repeats = 0
    for (const frame of frames) {
      if (frame.tick === frame.lastMove && frame.repeated) repeats++
    }
    cue.textContent = repeats
      ? t(`Gjentatte trekk bremset bonusen ${repeats}×. `, `Repeats held back your bonus ${repeats}×. `) +
        advice(end)
      : advice(end)
    if (practising) document.getElementById('resultLabel').textContent = practice
  }
  button.onclick = () => {
    if (!checkpoint) return
    guide ??= snowGuide(mountain.height, mount)
    practising = true
    resumePractice({ run: { ...checkpoint.run }, prefix: checkpoint.prefix.slice() })
  }
  function hud(r, replay) {
    const active = practising && !replay
    if (active) document.getElementById('lapLabel').textContent = practice
    map.hidden = label.hidden = !active || r.tick > (path.length * stride) / 2
    guide?.(map.hidden ? null : path, r.tick)
    if (!map.hidden && ctx) drawTrack(ctx, path, r)
    if (!r.chain && r.s < 25 && !r.snowLoad && !r.flight) toast.textContent = fork
    bar.hidden = !r.chain || replay
    if (!bar.hidden) {
      bar.style.transform = 'scaleX(' + Math.max(0, 1 - (r.tick - r.lastMove) / CHAIN_TICKS) + ')'
      bar.classList.toggle('repeat', r.repeated)
      if (r.repeated && toast.classList.contains('ok') && r.tick - r.lastMove > CHAIN_TICKS / 2)
        toast.textContent =
          r.lastSkill === 'air' ? t('Ta en sving', 'Carve next') : t('Land et hopp', 'Land a jump')
    }
  }
  return {
    get practising() {
      return practising
    },
    hud,
    result,
    reset() {
      practising = false
      guide?.(null)
      checkpoint = path = null
      bar.hidden = map.hidden = label.hidden = true
    },
  }
}
