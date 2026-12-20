import { createRun, step, HZ, MAX_TICKS } from './physics.js'
import { OBJECTS } from './layout.js'

export function freshRun() {
  return { ...createRun(), trail: [] }
}

export function advance(r, mask) {
  step(r, mask)
  const { x, s, y, air, lean, v, tick } = r
  const trail = (r.trail ??= [])
  if (trail.length >= 150) trail.shift()
  trail.push({ x, s, y, air, lean, v, tick })
}

export function encodeRun(inputs) {
  return (
    '#film1=' +
    btoa(inputs.map(([tick, mask]) => String.fromCharCode(tick >> 8, tick & 255, mask)).join(''))
      .replaceAll('+', '-')
      .replaceAll('/', '_')
  )
}
export function decodeRun(hash) {
  if (!/^#film1=[a-zA-Z0-9_-]*$/.test(hash) || hash.length > 7 + MAX_TICKS * 4) return null
  const code = hash.slice(7)
  if (code.length % 4) return null
  const data = atob(code.replaceAll('-', '+').replaceAll('_', '/'))
  const inputs = []
  for (let i = 0; i < data.length; i += 3) {
    const tick = (data.charCodeAt(i) << 8) + data.charCodeAt(i + 1)
    const mask = data.charCodeAt(i + 2)
    if (tick >= MAX_TICKS || mask > 31 || tick <= (inputs.at(-1)?.[0] ?? -1)) return null
    inputs.push([tick, mask])
  }
  return inputs
}

function player(inputs) {
  let r = freshRun(),
    cursor = 0
  return function seek(tick) {
    if (r.tick > tick) {
      r = freshRun()
      cursor = 0
    }
    while (r.tick < tick && !r.done) {
      if (inputs[cursor]?.[0] === r.tick) cursor++
      advance(r, inputs[cursor - 1]?.[1] ?? 0)
    }
    return r
  }
}

export const watchRun = (inputs) => player(inputs)(MAX_TICKS)

// Select dense sequences, not just the three highest single awards.
// Cut in time order so the viewer sees how the combo was built.
export function replay(run, inputs, highlights) {
  const end = run.tick / HZ
  const chosen = []
  if (highlights) {
    const moments = run.events
      .filter((e) => !e.secondary)
      .map((e) => {
        const nearby = run.events.filter((other) => Math.abs(other.tick - e.tick) < HZ * 0.46)
        let value = nearby.reduce((v, other) => v + other.points, e.points)
        if (OBJECTS[e.id].kind === 'glass') value += 350
        return { at: e.tick / HZ, value }
      })
    moments.sort((a, b) => b.value - a.value)
    for (const m of moments) {
      if (chosen.every((t) => Math.abs(m.at - t) > 2.45)) chosen.push(m.at)
      if (chosen.length === 3) break
    }
  }
  const clips = []
  let duration = 0
  function add(from, to, rate, angle) {
    clips.push({ start: duration, from, rate, angle })
    duration += (to - from) / rate
  }
  if (!chosen.length) add(0, end, 1, 'follow')
  chosen
    .sort((a, b) => a - b)
    .forEach((at, i) => {
      const angle = ['left', 'close', 'right'][i]
      add(Math.max(0, at - 1), at - 0.13, 1, angle)
      add(at - 0.13, at + 0.41, 0.32, angle)
      add(at + 0.41, Math.min(end + 0.6, at + 1.32), 0.9, angle)
    })
  const sample = player(inputs)
  function seek(t, choice = 'auto', reduced = false) {
    const at = Math.min(duration, Math.max(0, t))
    const clip = clips.findLast((c) => c.start <= at)
    const time = clip.from + (at - clip.start) * clip.rate
    const angle = choice === 'auto' ? (reduced ? 'follow' : clip.angle) : choice
    return { frame: sample(Math.round(time * HZ)), time, angle }
  }
  return { duration, seek }
}
