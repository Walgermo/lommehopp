import { HZ, LENGTH, SECOND } from './physics.js'

// All three trials are overlays. Classic replays, terrain and timing stay identical.
export const gates = [
  { s: 85, x: 3, radius: 1.7 },
  { s: 155, x: -1.1, radius: 1.7 },
  { s: 245, x: 1.55, radius: 1.55 },
  { s: 335, x: -1.7, radius: 1.7 },
]
export const rock = { s: 250, x: -1, radius: 1.8, height: 1.85 }
export const trials = ['drop', 'gates', 'rock']
export const medalTimes = { drop: [6240, 6343], rock: [6450, 6600], gates: [6500, 6900] }

export function dailyTrial(day) {
  return trials[Math.floor(Date.parse(day) / 86400000) % trials.length]
}

export function trialFrom(url) {
  const key = url.searchParams.get('fjell')
  const event = url.pathname === '/' && trials.includes(key) ? key : null
  const pin = Number(url.searchParams.get('pin'))
  const target = Number(url.searchParams.get('beat'))
  return {
    event,
    start: event && Number.isInteger(pin) && Math.abs(pin) <= 900 ? pin / 100 : 0,
    target: event && Number.isInteger(target) && target > 0 && target < 17000 ? target : 0,
  }
}

export function trialPath(event, start, ms) {
  const query = new URLSearchParams({ fjell: event, pin: Math.round(start * 100) })
  if (ms) query.set('beat', ms)
  return '/?' + query
}

export function crossing(frames, s) {
  const index = frames.findIndex((f) => f.s >= s)
  if (index < 1) return
  const a = frames[index - 1],
    b = frames[index]
  const t = (s - a.s) / (b.s - a.s)
  return {
    x: a.x + (b.x - a.x) * t,
    air: a.air + (b.air - a.air) * t,
    hop: a.hopLaunch && b.hopLaunch,
    ms: Math.round(((a.tick + t) * SECOND * 1000) / HZ),
  }
}

// A natural flight over the foam marker doesn't count. The player has to pop.
export function passed(mark, point) {
  return (
    !!point &&
    Math.abs(point.x - mark.x) <= mark.radius &&
    (!mark.height || (!!point.hop && point.air >= mark.height))
  )
}

export function medal(event, frames) {
  const last = frames.at(-1)
  if (!event || last?.status !== 'finished') return 0
  if (event === 'gates' && !gates.every((g) => passed(g, crossing(frames, g.s)))) return 0
  if (event === 'rock' && !passed(rock, crossing(frames, rock.s))) return 0
  const [gold, silver] = medalTimes[event]
  return last.ms <= gold ? 3 : last.ms <= silver ? 2 : 1
}

// Save only a sparse trace in local storage. Replaying physics at page load
// would stall input. Keep the full simulation precision for the split clock.
export function trace(start, frames) {
  const splits = [1, 2, 3].map((i) => crossing(frames, (LENGTH * i) / 3)?.ms)
  const line = []
  for (let i = 0; i < frames.length; i += 4) {
    const { x, s, y } = frames[i]
    line.push([x, s, y].map((n) => Math.round(n * 100) / 100))
  }
  const last = frames.at(-1)
  if ((frames.length - 1) % 4) line.push([last.x, last.s, last.y])
  return { start, splits, line, ticks: last.tick }
}

export function readTrace(raw, best) {
  try {
    const { start, splits, line, ticks } = JSON.parse(raw)
    if (
      !Number.isFinite(start) ||
      Math.abs(start) > 9 ||
      !Number.isInteger(ticks) ||
      ticks < 2 ||
      ticks > 7200 ||
      !Array.isArray(splits) ||
      splits.length !== 3 ||
      !splits.every(Number.isFinite) ||
      splits[2] !== best ||
      !Array.isArray(line) ||
      line.length !== Math.ceil((ticks - 1) / 4) + 1 ||
      !line.every((p) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite))
    )
      return
    return { start, splits, line, ticks }
  } catch {
    /* local data may be unavailable */
  }
}

export function sectorTimes({ splits }) {
  return splits.map((ms, i) => (ms ? ms - (splits[i - 1] || 0) : null))
}

export function sample({ line, ticks }, tick, point) {
  const pos = Math.max(0, Math.min(tick - 1, ticks - 1))
  const index = Math.min(Math.floor(pos / 4), line.length - 2)
  const a = line[index],
    b = line[index + 1]
  const fraction = (pos - index * 4) / Math.min(4, ticks - 1 - index * 4)
  for (let i = 0; i < 3; i++) point[i] = a[i] + (b[i] - a[i]) * fraction
  return point
}
