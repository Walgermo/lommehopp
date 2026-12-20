import { createRace, stepRace } from './race.js'
import { checkpointTimes } from './checkpoints.js'

const limit = 120
const intervals = 150
export const medals = [31000, 37000, 45000]
const key = (owner) => 'rush-trial-v1:' + (owner ?? 'guest')

// One reference per player and course. No contact, drafting or room state can
// be affected by the pace trace. Store only first passage times, not inputs.
export function trialBest(store, owner, seed) {
  const best = records(store, owner).find((r) => r?.seed === seed)
  if (
    best?.seed !== seed ||
    !Array.isArray(best.splits) ||
    best.splits.length !== 3 ||
    !Array.isArray(best.line) ||
    best.line.length !== intervals + 1 ||
    !best.line.every((x) => Number.isInteger(x) && Math.abs(x) < 10000) ||
    !Array.isArray(best.pace) ||
    best.pace.length !== intervals + 1 ||
    best.pace[0] !== 0
  )
    return
  const ordered = (v, i, a) => Number.isInteger(v) && v >= 0 && v <= limit * 1000 && (!i || v >= a[i - 1])
  if (
    best.pace.every(ordered) &&
    best.splits.every(ordered) &&
    best.splits[0] > 0 &&
    best.pace.at(-1) <= best.splits[2]
  )
    return best
}

// Bound storage even if a tab stays open overnight. Recheck on completion so
// a slower run in a second tab cannot replace a newly posted record.
function records(store, owner) {
  try {
    const rows = JSON.parse(store.getItem(key(owner)))
    if (Array.isArray(rows)) return rows
  } catch {
    // Keep the race playable when local data cannot be read.
  }
  return []
}

export function startTrial(course, player, store, owner) {
  const players = [player]
  const frame = { ...createRace(course, players), players, phase: 'countdown', seed: course.seed, remaining: 3 }
  const [r] = frame.riders
  const input = { steer: 0, tilt: 0, jump: false }
  const inputs = new Map([[r.id, input]])
  const clocks = checkpointTimes(course)
  const splits = clocks.sample(r, 0)
  const best = trialBest(store, owner, course.seed)
  const pace = [0]
  const line = [Math.round(r.x * 100)]
  const step = course.length / intervals
  let elapsed = 0,
    countdown = 180,
    result
  function control(action) {
    input.steer = action.steer
    input.tilt = action.tilt
    if (frame.phase === 'race' && action.jump) input.jump = true
  }
  function advance(dt) {
    elapsed += dt * 60
    while (elapsed >= 1 && !result) {
      elapsed--
      if (countdown) {
        frame.remaining = --countdown / 60
        if (!countdown) {
          frame.phase = 'race'
          frame.remaining = limit
        }
        continue
      }
      const last = r.s
      const lastX = r.x
      stepRace(frame, inputs)
      input.jump = false
      clocks.sample(r, frame.time)
      while (pace.length <= intervals && r.s >= pace.length * step) {
        const fraction = (r.s - pace.length * step) / (r.s - last)
        line.push(Math.round(100 * (r.x - fraction * (r.x - lastX))))
        pace.push(Math.round((frame.time - fraction / 60) * 1000))
      }
      frame.remaining = Math.max(0, limit - frame.time)
      if (frame.remaining && r.finish == null) continue
      const prior = trialBest(store, owner, course.seed) ?? best
      const pb = r.finish != null && (!prior || splits[2] < prior.splits[2])
      result = { pb, splits, best: prior, style: r.stats.style, speed: r.stats.speed }
      if (pb) {
        const older = records(store, owner)
          .filter((v) => v?.seed !== course.seed)
          .slice(0, 2)
        store.setItem(key(owner), JSON.stringify([{ seed: course.seed, splits, pace, line }, ...older]))
      }
      frame.phase = 'results'
    }
  }
  function delta() {
    if (!best) return null
    if (result) return splits[2] == null ? null : splits[2] - best.splits[2]
    if (r.s >= course.length || r.s <= 0) return null
    const index = r.s / step
    const i = Math.floor(index)
    return Math.round(frame.time * 1000 - best.pace[i] - (index - i) * (best.pace[i + 1] - best.pace[i]))
  }
  return {
    frame,
    control,
    advance,
    delta,
    splits,
    best,
    get result() {
      return result
    },
  }
}
