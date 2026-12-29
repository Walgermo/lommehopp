import { createRace, stepRace } from './race.js'
import { checkpointTimes } from './checkpoints.js'
import { inputCode, readCode, packTape, unpackTape, sectorTime, trialVersion } from './sector.js'
import { localMotion } from './local-motion.js'

const limit = 120
export const intervals = 150
export const medals = [31000, 37000, 45000]
const key = (owner) => 'rush-trial-v2:' + (owner ?? 'guest')

// One reference per player and course. No contact, drafting or room state can
// be affected by the pace trace. Input history restores the exact rolling start.
export function trialBest(store, owner, seed) {
  const best = records(store, owner).find((r) => r?.seed === seed)
  if (
    best?.seed !== seed ||
    (best.version != null && ![2, trialVersion].includes(best.version)) ||
    !unpackTape(best.tape, best.version ?? 2) ||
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

export function trialRank(ms, carves, shortcuts) {
  if (ms == null) return -1
  return medals.findIndex((limit, i) => ms <= limit && (i > 0 || carves + shortcuts >= 2))
}

// Decode a friend's line locally and derive the target from the simulation.
// No time or checkpoint state from the link can be written to a record.
export function challengeLine(course, player, { tape, sector, version = trialVersion }) {
  const ticks = unpackTape(tape, version)
  if (!ticks) return
  const replay = simulate(course, player, null, null, null, version)
  replay.advance(3)
  for (const code of ticks) {
    replay.control(readCode(code))
    replay.advance(1 / 60)
    if (replay.splits[sector] != null) return replay.trace()
  }
}

export function startTrial(course, player, store, owner, practice) {
  return simulate(course, player, store, owner, practice, practice ? practice.reference.version ?? 2 : trialVersion)
}

// A slow run can still include a record sector. Keep the complete input
// prefix for that sector so both players can take the same rolling start.
export function fastestSector(best, sector) {
  const saved = best.sectors?.[sector]
  const ms = sectorTime(best.splits, sector)
  if (saved && [2, trialVersion].includes(saved.version) && Number.isInteger(saved.ms) && saved.ms > 0 && saved.ms < ms && unpackTape(saved.tape, saved.version))
    return saved
  return { ms, tape: best.tape, version: best.version ?? 2 }
}

// Compare the tracks at the gate itself. The second shortcut exits just past
// split two, so checking the exit bonus would make a sector duel unwinnable.
export function alternateLine(course, sector, reference) {
  const gate = course.glades[sector]
  const index = gate ? Math.round(gate.s / course.length * intervals) : intervals
  const x = reference.line[index] / 100
  if (!gate) {
    const side = x < 0 ? 1 : -1
    return { index, kind: 'ice', side, x: side * 14 }
  }
  if (Math.abs(x - gate.x) <= 4.5) return { index, kind: 'main', x: course.line(gate.s) }
  return { index, kind: 'fork', x: gate.x, side: gate.side }
}

export function onAlternateLine(goal, line) {
  if (line.length <= goal.index) return null
  const x = line[goal.index] / 100
  if (goal.kind === 'ice') return x * goal.side >= 7
  return Math.abs(x - goal.x) <= (goal.kind === 'fork' ? 4.5 : 7)
}

function simulate(course, player, store, owner, practice, version) {
  const players = [player]
  const frame = { ...createRace(course, players), players, phase: 'countdown', seed: course.seed, remaining: 3 }
  frame.packedRecovery = version >= 3
  const [r] = frame.riders
  const input = { steer: 0, tilt: 0, jump: false }
  const inputs = new Map([[r.id, input]])
  const clocks = checkpointTimes(course)
  const splits = clocks.sample(r, 0)
  const best = practice?.reference ?? (store && trialBest(store, owner, course.seed))
  const sector = practice?.sector ?? 2
  const goal = best && alternateLine(course, sector, best)
  const ticks = []
  let lastCarve, lastShortcut, lastSteer = -Infinity, carves = 0, shortcuts = 0
  let recoveryUntil = 0
  const pace = [0]
  const line = [Math.round(r.x * 100)]
  const spacing = course.length / intervals
  const motion = localMotion()
  let elapsed = 0,
    countdown = practice ? 90 : 180,
    result
  function trace() {
    return { version, seed: course.seed, splits, pace, line, tape: packTape(ticks) }
  }
  // Replay to the first crossing, including ice, snow pressure, arm phase,
  // airtime and any ongoing tumble. All timing remains on the race clock.
  if (practice && sector > 0) {
    for (const code of unpackTape(best.tape, best.version ?? 2)) {
      Object.assign(input, readCode(code))
      step()
      if (splits[sector - 1] != null) break
    }
    input.steer = input.tilt = 0
  }
  const startMs = splits[sector - 1] ?? 0
  function control(action) {
    input.steer = action.steer ?? 0
    input.tilt = action.tilt ?? 0
    if (frame.phase === 'race' && action.jump) input.jump = true
  }
  function step() {
    motion.before(frame)
    const falling = r.fall
    ticks.push(inputCode(input))
    if (input.steer && !r.fall) lastSteer = r.s
    const last = r.s
    const lastX = r.x
    stepRace(frame, inputs)
    if (falling && !r.fall) recoveryUntil = frame.tick + 120
    input.jump = false
    clocks.sample(r, frame.time)
    while (pace.length <= intervals && r.s >= pace.length * spacing) {
      const fraction = (r.s - pace.length * spacing) / (r.s - last)
      line.push(Math.round(100 * (r.x - fraction * (r.x - lastX))))
      pace.push(Math.round((frame.time - fraction / 60) * 1000))
    }
    if (r.carveS != null && r.carveS !== lastCarve) {
      lastCarve = r.carveS
      carves++
    }
    if (r.lastGlade != null && r.lastGlade !== lastShortcut) {
      lastShortcut = r.lastGlade
      // On a few mountains the side slope itself funnels an idle ski
      // through both forks. Require a steering choice on each approach.
      const gate = course.glades.find(g => g.s === r.lastGlade)
      if (lastSteer >= gate.start && lastSteer <= gate.exit) shortcuts++
    }
  }
  function advance(dt) {
    elapsed += dt * 60
    while (elapsed >= 1 && !result) {
      elapsed--
      if (countdown) {
        frame.remaining = --countdown / 60
        if (!countdown) {
          frame.phase = 'race'
          frame.remaining = limit - frame.time
        }
        continue
      }
      step()
      frame.remaining = Math.max(0, limit - frame.time)
      if (frame.remaining && splits[sector] == null) continue
      const prior = practice || !store ? best : trialBest(store, owner, course.seed) ?? best
      const pb = !!store && !practice && r.finish != null && (!prior || splits[2] < prior.splits[2])
      const rank = practice ? -1 : trialRank(splits[2], carves, shortcuts)
      result = { pb, splits, best: prior, rank, style: r.stats.style, speed: r.stats.speed }
      if (!practice && store && r.finish != null) {
        const current = trace()
        const sectors = splits.map((_, i) => {
          const previous = prior && fastestSector(prior, i)
          const ms = sectorTime(splits, i)
          if (previous && previous.ms <= ms) return previous
          return { ms, tape: current.tape, version }
        })
        result.sectors = sectors
        const update = pb || sectors.some((s, i) => s.ms < fastestSector(prior, i).ms)
        if (update) {
          const record = pb ? current : prior
          // Avoid copying a long tape when the full PB owns this split.
          const saved = sectors.map(s => s.tape === record.tape && s.version === (record.version ?? 2) ? null : s)
          const older = records(store, owner)
            .filter((v) => v?.seed !== course.seed)
            .slice(0, 2)
          store.setItem(key(owner), JSON.stringify([{ ...record, sectors: saved }, ...older]))
        }
      }
      frame.phase = 'results'
    }
  }
  function delta() {
    if (!best) return null
    if (result) return splits[sector] == null ? null : splits[sector] - best.splits[sector]
    if (r.s >= course.length || r.s <= 0) return null
    const index = r.s / spacing
    const i = Math.floor(index)
    if (i + 1 >= best.pace.length) return null
    return Math.round(frame.time * 1000 - best.pace[i] - (index - i) * (best.pace[i + 1] - best.pace[i]))
  }
  return {
    frame,
    // At 60 Hz elapsed can be exactly zero. Once the trial clock stops,
    // show the water contact instead of holding the last airborne pose.
    picture: () => (result ? frame : motion.sample(frame, elapsed)),
    trace,
    practice,
    startMs,
    goal,
    get alternate() { return goal && onAlternateLine(goal, line) },
    get recovering() { return frame.tick < recoveryUntil },
    get carves() { return carves },
    get shortcuts() { return shortcuts },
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
