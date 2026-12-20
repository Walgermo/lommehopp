import {
  EVENTS,
  FORMATS,
  HZ,
  forkBonus,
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
export function replayDriver(course, inputs, format) {
  const run = courseRun(course, format)
  let cursor = 0
  let mask = 0
  return {
    run,
    advance(simulate = step) {
      if (inputs[cursor]?.[0] === run.tick) mask = inputs[cursor++][1]
      simulate(run, mask)
    },
  }
}
export function verifyReplay(course, film, format = 'open') {
  if ((film?.format ?? 'open') !== format) return null
  if (film?.course !== course || !Array.isArray(film.inputs) || film.inputs.length > MAX_TICKS) return null
  let last = -1
  for (const row of film.inputs) {
    if (!Array.isArray(row) || row.length !== 2) return null
    const [tick, mask] = row
    if (!Number.isInteger(tick) || tick <= last || tick >= MAX_TICKS) return null
    if (!Number.isInteger(mask) || mask < 0 || mask > 15) return null
    last = tick
  }
  const replay = replayDriver(course, film.inputs, format)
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
    let extra = gatePoints(true, true, result.multiplier) + forkBonus(run, i, bank, true) - result.points
    if (!result.hit) {
      let combo = result.multiplier
      for (const next of run.results.slice(i + 1)) {
        if (!next.hit) break
        combo = nextMultiplier(combo)
        extra += gatePoints(true, next.center, combo - next.multiplier)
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

// The three layouts and four objectives are coprime. Each pairing appears
// exactly once in twelve days, and every event remains available for practice.
export function formatOfDay(osloDate) {
  return FORMATS[Math.floor(Date.parse(osloDate) / 86400000) % FORMATS.length]
}

export function routeOf(run) {
  let route = ''
  const gates = gatesFor(run.course)
  for (let i = 0; i < run.results.length; i++) {
    const gate = gates[i]
    if (gate.bank) route += targetGate(gate, run.crossings[i]) === gate.bank ? 'B' : 'Y'
  }
  return route
}

// Measured water-exit ticks on the five-centre reference line (YY, BY, YB, BB).
// See pond-events.test.mjs. Holding the other fork fixed matters, since two
// consecutive banks can be faster than cutting back across the water.
export const referenceTicks = {
  bay: [1255, 1272, 1267, 1268],
  inlet: [1256, 1267, 1266, 1265],
  cape: [1257, 1263, 1263, 1277],
}

export function forkPreview(run, i) {
  const gate = gatesFor(run.course)[i]
  if (!gate?.bank) return null
  const earlier = routeOf(run)
  const times = referenceTicks[run.course]
  const nextBlue = run.format === 'YB' || run.format === 'precision'
  const yellow = earlier ? Number(earlier === 'B') : nextBlue ? 2 : 0
  const blue = yellow + (earlier ? 2 : 1)
  return {
    seconds: (times[blue] - times[yellow]) / HZ,
    yellow: forkBonus(run, i, false, true),
    blue: forkBonus(run, i, true, true),
    blueLeft: gate.bank.x < gate.x,
  }
}

// A clean pass through the wrong colour can still cost more than a wide
// pass on the right line. Keep the actual crossing intact in the breakdown.
export function practiceTarget(run, rows) {
  let focus = null
  const gates = gatesFor(run.course)
  for (const row of rows) {
    const gate = gates[row.index]
    let target = row
    if (gate.bank && run.format) {
      const gain = forkBonus(run, row.index, !row.bank, true) - forkBonus(run, row.index, row.bank, true)
      if (gain > 0) {
        const offset = run.crossings[row.index] - (row.bank ? gate : gate.bank).x
        target = { ...row, offset, bank: !row.bank, extra: row.extra + gain }
      }
    }
    if (target.extra > (focus?.extra ?? 0)) focus = target
  }
  return focus
}

export function gatePractice(result, inputs, focus, simulate = step) {
  const replay = replayDriver(result.course, inputs, result.format)
  // Start just after the previous gate or 1.2 seconds before the target.
  // Feed the same input stream, including trim, yaw and lateral velocity.
  const start = Math.max(result.results[focus.index - 1]?.tick ?? 0, focus.tick - Math.round(1.2 * HZ))
  while (!replay.run.done && replay.run.tick < start) replay.advance(simulate)
  return replay.run
}
