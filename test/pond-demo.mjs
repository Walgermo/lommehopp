import { GATES, SWEET, MAX_TICKS, gatesFor, courseRun, step } from '../src/pond/physics.js'

// Drives the same four buttons as a live run. Also useful for recording a
// full five-gate input stream to exercise playback and server verification.
export function demoMask(r) {
  if (r.phase === 'snow') return 1
  if (r.phase !== 'water') return 0
  const gate = GATES[r.results.length]
  const dx = (gate?.x ?? 0) - r.x - r.vx * 0.16
  const steer = dx > 0.18 ? 8 : dx < -0.18 ? 4 : 0
  return steer | (r.target - r.trim > SWEET / 2 ? 2 : 0)
}

export function eventDemo(course, format, route, period = 1, phase = 0, miss = -1) {
  const gates = gatesFor(course)
  const first = gates.findIndex((g) => g.bank)
  const run = courseRun(course, format)
  const inputs = [[0, 1]]
  let mask = 1
  while (!run.done && run.tick < MAX_TICKS) {
    if (run.tick % period === phase) {
      const last = mask
      if (run.phase === 'snow') mask = 1
      else if (run.phase === 'water') {
        const i = run.results.length
        const g = gates[i]
        const target = g?.bank && route[i - first] === 'B' ? g.bank : g
        const dx = (i === miss ? 3 : (target?.x ?? 0)) - run.x - run.vx * 0.16
        mask = (dx > 0.18 ? 8 : dx < -0.18 ? 4 : 0) | (run.target - run.trim > SWEET / 2 ? 2 : 0)
      } else mask = 0
      if (mask !== last) inputs.push([run.tick, mask])
    }
    step(run, mask)
  }
  return { run, film: { course, format, ticks: run.tick, score: run.score, inputs } }
}
