import { createRun, step, HZ, MAX_TICKS, groundSlope } from './physics.js'
import { OBJECTS, crossSlope, creek, HOUSES } from './layout.js'
import { trackFlight } from './cinematic.js'
import * as original from './legacy/physics.js'

export function freshRun(legacy = false) {
  return { ...(legacy ? original.createRun() : createRun()), legacy, trail: [] }
}

export function advance(r, mask) {
  if (r.legacy) original.step(r, mask)
  else step(r, mask)
  const { x, s, y, air, lean, v, tick } = r
  const trail = (r.trail ??= [])
  if (trail.length >= 150) trail.shift()
  const point = { x, s, y, air, lean, v, tick }
  if (!r.legacy) {
    trackFlight(r)
    point.tumbling = r.tumbling
    point.snow = !air && creek(s, x) < 0.55 &&
      !HOUSES.some((h) => s >= h.s && s < h.s + h.d && Math.abs(x - h.x) < h.w / 2)
    point.bank = crossSlope(s, x)
    point.grade = groundSlope(s, x)
  }
  trail.push(point)
}

export function encodeRun(inputs) {
  return (
    '#film2=' +
    btoa(inputs.map(([tick, mask]) => String.fromCharCode(tick >> 8, tick & 255, mask)).join(''))
      .replaceAll('+', '-')
      .replaceAll('/', '_')
  )
}
export function decodeRun(hash) {
  const legacy = hash.startsWith('#film1=')
  const limit = legacy ? original.MAX_TICKS : MAX_TICKS
  if (hash.length > 7 + limit * 4 || !/^#film[12]=[a-zA-Z0-9_-]*$/.test(hash)) return null
  const code = hash.slice(7)
  if (code.length % 4) return null
  const data = atob(code.replaceAll('-', '+').replaceAll('_', '/'))
  const inputs = []
  for (let i = 0; i < data.length; i += 3) {
    const tick = (data.charCodeAt(i) << 8) + data.charCodeAt(i + 1)
    const mask = data.charCodeAt(i + 2)
    if (tick >= limit || mask > 31 || tick <= (inputs.at(-1)?.[0] ?? -1)) return null
    inputs.push([tick, mask])
  }
  return { inputs, legacy }
}

// Retain up to ten seconds of recent checkpoints per open movie.
const checkpointCount = 8
const checkpointTicks = 150

// Simulation frames contain plain records and arrays of primitives or
// nested records. Copy both ways so playback cannot mutate saved history,
// including on older devices without structuredClone.
function copyFrame(value) {
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map(copyFrame)
  const copy = { ...value }
  for (const key in copy) {
    if (typeof copy[key] === 'object') copy[key] = copyFrame(copy[key])
  }
  return copy
}

function player(inputs, legacy, replaying = false) {
  let r = freshRun(legacy),
    cursor = 0
  const checkpoints = replaying && !legacy ? [] : null
  return function seek(tick) {
    if (r.tick > tick) {
      const index = Math.floor(tick / checkpointTicks)
      const saved = checkpoints?.[index % checkpointCount]
      // A long jump can land on a slot reused for another checkpoint.
      if (saved && saved.frame.tick === index * checkpointTicks) {
        r = copyFrame(saved.frame)
        cursor = saved.cursor
      } else {
        r = freshRun(legacy)
        cursor = 0
      }
    }
    while (r.tick < tick && !r.done) {
      if (inputs[cursor]?.[0] === r.tick) cursor++
      advance(r, inputs[cursor - 1]?.[1] ?? 0)
      // Record on the way forward so the first short rewind is cheap.
      // The cursor still points at any key change on this exact tick.
      if (checkpoints && r.tick % checkpointTicks === 0) {
        const slot = (r.tick / checkpointTicks) % checkpointCount
        if (checkpoints[slot]?.frame.tick !== r.tick) checkpoints[slot] = { frame: copyFrame(r), cursor }
      }
    }
    return r
  }
}

// Restore the exact prefix, including pending debris and held controls.
// A key changing on the checkpoint tick belongs to the new attempt.
export function practiceFrom(history, tick) {
  const inputs = history.filter(([at]) => at < tick)
  return { run: player(inputs, false)(tick), inputs }
}

// Build the unranked starting state only on the first practice click.
// Each attempt can change controls, break objects and extend the trail
// without touching the saved approach or a different checkpoint.
export function practiceStarter(history, tick) {
  const saved = practiceFrom(history, tick)
  saved.inputs = saved.inputs.map((row) => row.slice())
  return () => copyFrame(saved)
}

export function watchRun(inputs, legacy = false) {
  return player(inputs, legacy)(legacy ? original.MAX_TICKS : MAX_TICKS)
}

// Prefer the start of a cascade. A row of impacts within one set piece
// shouldn't crowd a different line or recovery out of the highlight reel.
export function highlightMoments(run) {
  const rewards = new Map()
  for (const hit of run.events) {
    const id = hit.root ?? hit.id
    rewards.set(id, (rewards.get(id) ?? 0) + hit.points)
  }
  const moments = []
  for (const hit of run.events) {
    if (hit.secondary) continue
    const { kind, zone } = OBJECTS[hit.id]
    const family =
      hit.bonus === 'brake'
        ? 'brake'
        : kind === 'support'
          ? 'collapse'
          : kind === 'glass'
            ? 'window'
            : kind === 'bell' || zone === 'pier'
              ? 'finish'
              : hit.charged
                ? 'kick'
                : hit.reaction || kind
    const angle =
      family === 'window'
        ? 'follow'
        : family === 'collapse'
          ? 'high'
          : family === 'kick'
            ? 'close'
            : hit.side < 0
              ? 'right'
              : 'left'
    const value = rewards.get(hit.id) + (hit.bonus ? 300 : 0) + (kind === 'support' ? 500 : 0)
    moments.push({ at: hit.tick / HZ, value, zone, family, angle })
  }
  moments.sort((a, b) => b.value - a.value)
  const chosen = []
  for (const distinct of [true, false]) {
    for (const m of moments) {
      if (chosen.length === 3) break
      if (chosen.some((c) => Math.abs(c.at - m.at) <= 2.5)) continue
      if (distinct && chosen.some((c) => c.family === m.family || c.zone === m.zone)) continue
      if (chosen.some((c) => c.angle === m.angle)) {
        m.angle = ['close', 'high', 'follow', 'left', 'right'].find((a) => !chosen.some((c) => c.angle === a))
      }
      chosen.push(m)
    }
  }
  return chosen.sort((a, b) => a.at - b.at)
}

export function replay(run, inputs, highlights) {
  const end = run.tick / HZ
  const chosen = highlights && !run.legacy ? highlightMoments(run) : []
  const clips = []
  let duration = 0
  function add(from, to, rate, angle) {
    clips.push({ start: duration, from, rate, angle })
    duration += (to - from) / rate
  }
  if (!chosen.length) add(0, end, 1, 'follow')
  for (const { at, angle } of chosen) {
    add(Math.max(0, at - 1), at - 0.13, 1, angle)
    add(at - 0.13, at + 0.41, 0.32, angle)
    add(at + 0.41, Math.min(end + 0.6, at + 1.32), 0.9, angle)
  }
  const sample = player(inputs, run.legacy, true)
  function seek(t, choice = 'auto', reduced = false) {
    const at = Math.min(duration, Math.max(0, t))
    const clip = clips.findLast((c) => c.start <= at)
    const time = clip.from + (at - clip.start) * clip.rate
    const angle = choice === 'auto' ? (reduced ? 'follow' : clip.angle) : choice
    return { frame: sample(Math.round(time * HZ)), time, angle }
  }
  return { duration, seek }
}
