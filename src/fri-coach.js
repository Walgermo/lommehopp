import * as T from 'three/webgpu'
import { language } from './i18n.js'
import { storage } from './storage.js'
import { CHAIN_TICKS, forkEntry, forkBonus } from './freeride.js'
import { forkFlags } from './fri-flags.js'
import { rewind, rewindTicks, recordLine, keepLines, pathIndex } from './fri-practice.js'
import './fri-coach.css'

const t = (nb, en) => (language === 'nb' ? nb : en)
const practice = t('Øving · uranket', 'Practice · unranked')
const lineName = (line) =>
  line < 0 ? t('Pudder', 'Powder') : line > 0 ? t('Stup', 'Drop') : t('Midten', 'Centre')
const lastLine = t('Siste', 'Latest')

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

function drawTrack(ctx, path, run, anchor) {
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
  return (path, anchor) => {
    mesh.visible = !!path
    if (!path) {
      first = -1
      return
    }
    const start = Math.max(0, Math.floor(anchor / 16) * 16 - 8)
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
  const flags = forkFlags(mountain, mount)
  const bank = document.getElementById('bank')
  document.getElementById('photoMode').before(bank)
  const bankLabel = bank.lastChild
  const finish = bankLabel.textContent
  const controls = document.createElement('div')
  const anchor = document.createElement('select')
  const ghost = document.createElement('select')
  const split = document.createElement('output')
  controls.className = 'fri-select'
  anchor.id = 'fri-anchor'
  ghost.id = 'fri-ghost'
  anchor.ariaLabel = t('Øv fra', 'Practise from')
  ghost.ariaLabel = t('Sammenlign med', 'Compare with')
  controls.append(anchor, ghost)
  button.textContent = t('Øv her · uranket', 'Practise here · unranked')
  panel.append(cue, controls, split, button)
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
  let guide,
    original,
    chosen,
    paths,
    practising = false

  function selectGhost() {
    chosen = paths[ghost.value]
    map.ariaLabel = label.textContent = lineName(chosen.line)
    // Compare at the last split reached by both riders. Favour the first
    // split after the fork when drilling the opening line.
    const common = Math.min(original.latest.splits.length, chosen.splits.length)
    const k = anchor.value === 'fork' && common ? 1 : common
    split.hidden = !k || original.latest === chosen
    if (split.hidden) return
    const score = original.latest.splits[k - 1]
    const other = chosen.splits[k - 1]
    const diff = score - other
    split.textContent =
      `${k * 10} m · ${t('Du', 'You')} ${score} · ${lineName(chosen.line)} ${other} (${diff > 0 ? '+' : ''}${diff})`
  }
  ghost.onchange = anchor.onchange = selectGhost

  function result(frames, _personal, replay, start) {
    panel.hidden = replay && !original
    if (panel.hidden) return
    const end = frames.at(-1)
    if (!replay && !practising) {
      const latest = recordLine(frames)
      original = { frames, latest, start }
      const saved = keepLines(storage, mountain, latest)
      paths = [latest, ...saved.filter((line) => line !== latest)]
      ghost.replaceChildren()
      paths.forEach((rec, i) =>
        ghost.add(new Option((i ? lineName(rec.line) : lastLine) + ' · ' + rec.score, i)),
      )
      ghost.disabled = paths.length === 1
      if (paths.length > 1 && paths[1].path.at(-1) >= frames.at(-1).s * 10) ghost.value = '1'
      anchor.replaceChildren()
      if (frames.length > rewindTicks) anchor.add(new Option(t('Siste 5 s', 'Last 5 s'), 'last'))
      if (end.lastMove > rewindTicks / 3) anchor.add(new Option(t('Siste trekk', 'Last move'), 'move'))
      if (end.s >= forkEntry) anchor.add(new Option(t('Før veivalget', 'Before fork'), 'fork'))
      anchor.add(new Option(t('Fra start', 'Start'), 'start'))
    } else if (!replay) original.latest = recordLine(frames)
    selectGhost()
    const feedback = end.exitTick
      ? lineName(end.line) + ' +' + forkBonus + '. '
      : end.line
        ? t('Hold linjen mellom flaggene og land mykt. ', 'Stay between the flags and land softly. ')
        : t('Velg en side for +300. ', 'Take a side line for +300. ')
    const repeats = frames.some((frame) => frame.repeated)
    cue.textContent =
      feedback +
      (repeats
        ? t(
            'Korte hopp gir mindre ved gjentakelse. Prøv en S-sving.',
            'Repeated short hops pay less. Try an S-turn.',
          )
        : advice(end))
    if (practising) document.getElementById('resultLabel').textContent = practice
  }
  button.onclick = () => {
    if (!original) return
    guide ??= snowGuide(mountain.height, mount)
    guide(null) // Invalidate the drawn segment when switching ghosts.
    practising = true
    bankLabel.textContent = t('Avslutt øving', 'Finish practice')
    const { frames, start } = original
    resumePractice(rewind(frames, mountain, start, anchor.value))
  }
  function hud(r, replay) {
    flags.visible = r.s < 154
    const active = practising && !replay
    if (active) document.getElementById('lapLabel').textContent = practice
    const path = active ? chosen.path : null
    const index = active ? pathIndex(path, r.s) : 0
    map.hidden = label.hidden = !active || index * 2 >= path.length
    guide?.(map.hidden ? null : path, index)
    if (!map.hidden && ctx) drawTrack(ctx, path, r, index)
    const earned = r.tick - r.exitTick < 200
    const approaching = r.s < forkEntry
    const inLane = r.line && !r.exitTick && !r.missedLine && r.s < 182
    if ((approaching || inLane || earned) && !(r.snowLoad > 0.38 && !r.air)) {
      toast.hidden = false
      toast.classList.toggle('ok', earned)
      toast.textContent = approaching
        ? fork
        : lineName(r.line) + (earned ? ' +' + forkBonus : t(' · Land mykt', ' · Land softly'))
    }
    bar.hidden = !r.chain || replay
    if (!bar.hidden) {
      bar.style.transform = 'scaleX(' + Math.max(0, 1 - (r.tick - r.lastMove) / CHAIN_TICKS) + ')'
      bar.classList.toggle('repeat', r.repeated)
      if (!earned && r.repeated && toast.classList.contains('ok') && r.tick - r.lastMove > CHAIN_TICKS / 2)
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
      bankLabel.textContent = finish
      guide?.(null)
      flags.visible = true
      original = chosen = paths = null
      bar.hidden = map.hidden = label.hidden = true
    },
  }
}
