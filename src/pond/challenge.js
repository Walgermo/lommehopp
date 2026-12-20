import {
  EVENTS,
  MAX_TICKS,
  courseRun,
  gatePoints,
  nextMultiplier,
  gatesFor,
  step,
  targetGate,
} from './physics.js'

export function eventOfDay(osloDate) {
  return EVENTS[Math.floor(Date.parse(osloDate) / 86400000) % EVENTS.length]
}

// Never trust a local best or pose from storage. Replay the same button
// transitions that were sampled in the game, with the layout pinned.
export function replayDriver(course, inputs) {
  const run = courseRun(course)
  let cursor = 0
  let mask = 0
  return {
    run,
    advance() {
      if (inputs[cursor]?.[0] === run.tick) mask = inputs[cursor++][1]
      step(run, mask)
    },
  }
}
export function verifyReplay(course, film) {
  if (film?.course !== course || !Array.isArray(film.inputs) || film.inputs.length > MAX_TICKS) return null
  let last = -1
  for (const row of film.inputs) {
    if (!Array.isArray(row) || row.length !== 2) return null
    const [tick, mask] = row
    if (!Number.isInteger(tick) || tick <= last || tick >= MAX_TICKS) return null
    if (!Number.isInteger(mask) || mask < 0 || mask > 15) return null
    last = tick
  }
  const replay = replayDriver(course, film.inputs)
  const { run } = replay
  while (!run.done && run.tick < MAX_TICKS) replay.advance()
  if (!run.done || last >= run.tick || run.tick !== film.ticks || run.score !== film.score) return null
  return run
}

// The extra points from centring one gate, holding all other gate
// outcomes fixed. Speed and trim can still change on the next attempt.
export function gateReport(run, best) {
  const gates = gatesFor(run.course)
  return run.results.map((result, i) => {
    const x = run.crossings[i]
    const target = targetGate(gates[i], x)
    const offset = x - target.x
    const bank = target === gates[i].bank
    let extra = gatePoints(true, true, result.multiplier, bank) - result.points
    if (!result.hit) {
      let combo = result.multiplier
      for (const next of run.results.slice(i + 1)) {
        if (!next.hit) break
        combo = nextMultiplier(combo)
        extra += gatePoints(true, next.center, combo - next.multiplier, false)
      }
    }
    return {
      ...result,
      index: i,
      offset,
      bank,
      extra,
      delta: result.points - (best?.results[i]?.points ?? 0),
    }
  })
}

export function advanceGoals(progress, run, best) {
  const next = { ...progress }
  if (run.success) {
    next.crossed = true
    if (!next.clean && run.results.every((g) => g.center)) next.clean = run.course ?? 'classic'
    if (progress.clean && progress.clean !== (run.course ?? 'classic') && best && run.score > best.score)
      next.beaten = true
  }
  return next
}
