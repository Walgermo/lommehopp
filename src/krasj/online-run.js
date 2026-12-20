import { groundHeight, HZ } from './physics.js'
import { LENGTH } from './layout.js'
import { advance, freshRun } from './run.js'

// The server simulates slightly behind wall time to absorb network jitter.
// Keep a predicted local run and reconcile accepted edges, never a client score.
// A corrected input can change a whole chain of impacts, so rebuild the trail,
// broken objects and score together with the same deterministic replay steps.
export function onlineRun(id, send) {
  let run = freshRun()
  let inputs = []
  let state, previous, stamp, own

  function receive(frame, now) {
    previous = state
    state = frame
    stamp = now
    own = state.riders.find((r) => r.id === id)
    if (!own || own.dnf) return
    const accepted = state.inputs
    const boundary = own.tick
    const limit = own.done ? boundary : Math.max(run.tick, boundary)
    const through = Math.min(boundary, run.tick)
    let next = 0
    while (
      accepted[next]?.[0] < through &&
      accepted[next][0] === inputs[next]?.[0] &&
      accepted[next][1] === inputs[next][1]
    )
      next++
    // Resume from the last local tick when a hidden tab is behind. Only
    // a mismatch in the common prefix requires rebuilding the village.
    if (accepted[next]?.[0] < through || inputs[next]?.[0] < through) {
      run = freshRun()
      next = 0
    } else if (run.tick >= boundary) return
    const tail = own.done ? [] : inputs.filter(([tick]) => tick >= boundary)
    inputs = accepted.concat(tail)
    while (!run.done && run.tick < limit) {
      if (inputs[next]?.[0] === run.tick) next++
      advance(run, inputs[next - 1]?.[1] ?? 0)
    }
    inputs.length = next
  }

  function step(now, read) {
    if (!own || own.dnf || state.phase !== 'race') return []
    const age = Math.max(0, (now - stamp) / 1000)
    // A hidden tab or dropped connection must not race indefinitely ahead.
    const target = Math.floor((state.time + Math.min(age, 0.25)) * HZ)
    while (!run.done && run.tick < target) {
      const action = read()
      if ((inputs.at(-1)?.[1] ?? 0) !== action) {
        inputs.push([run.tick, action])
        send({ type: 'input', round: state.round, tick: run.tick, mask: action })
      }
      advance(run, action)
    }
    return rivals(previous, state, own, age, run.tick)
  }
  return {
    receive,
    step,
    get run() {
      return run
    },
    get inputs() {
      return inputs
    },
  }
}

// Rivals are visual references only. Project the last two samples towards
// the local skier's clock and blend across one snapshot interval. Use the
// ground under the projected skis instead of cutting through the slope.
function rivals(previous, state, own, age, tick) {
  const interval = state.time - previous?.time
  const blend = interval > 0 && interval < 0.25 ? Math.min(1, age / interval) : 1
  const ghosts = []
  for (const r of state.riders) {
    if (r === own || r.dnf || r.done) continue
    const a = blend < 1 && previous.riders.find((other) => other.id === r.id)
    const ahead = Math.max(0, Math.min(0.33, (tick - r.tick) / HZ))
    const ghost = { ...r, s: r.s + r.v * ahead, x: r.x + r.vx * ahead }
    if (a) {
      const dt = ahead + (r.tick - a.tick) / HZ
      ghost.s += (a.s + dt * a.v - ghost.s) * (1 - blend)
      ghost.x += (a.x + dt * a.vx - ghost.x) * (1 - blend)
      for (const key of ['air', 'yaw', 'pitch', 'roll', 'spin', 'lean']) {
        ghost[key] = a[key] + (r[key] - a[key]) * blend
      }
    }
    ghost.s = Math.min(LENGTH, ghost.s)
    ghost.y = groundHeight(ghost.s, ghost.x) + ghost.air
    ghosts.push(ghost)
  }
  return ghosts
}
