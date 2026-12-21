// Main game (Fjellside, Hoppbakke, Frikjøring): build the pipelines of every
// effect behind the loading label. A hands-off run is simulated off to the
// side (the player's run is untouched) and drawn in the states whose effects
// otherwise compile mid-run: carving spray and motion blur, flight, crash
// ragdoll and snow bed, finish runout and a replay close-up. The shared
// prewarm (src/gpu/prewarm.js) also reveals every hidden object in each
// draw. The last draw returns to the start gate, which resets tracks, spray,
// rock snow and the ragdoll exactly like a replay seek to tick 0.

const HZ = 120
const LIMIT = 45 * HZ

function simulate(createRun, step, record, x) {
  const run = createRun(x)
  const frames = []
  while (run.status === 'running' && frames.length < LIMIT) {
    step(run, 0)
    frames.push(record(run, frames.at(-1), frames.length / HZ))
  }
  return frames
}

/**
 * The frame states (partial scene.draw() frames, src/scene.js) to warm, in order.
 * @param {object} sim
 * @param {(x: number) => object} sim.createRun
 * @param {(run: object, input: number) => void} sim.step
 * @param {(run: object, previous: object | undefined, windTime: number) => object} sim.record
 * @param {number} sim.start Start placement of the player's run.
 * @param {boolean} [sim.jump]
 */
export function warmupStates({ createRun, step, record, start, jump = false }) {
  const ready = createRun(start)
  const states = [{ run: ready, mode: 'ready', time: 0 }]
  const runs = [simulate(createRun, step, record, start)]
  // A crash is the most expensive first-time effect. Ski into the trees on
  // the race course if the straight run from the gate stays clean.
  if (!jump && runs[0].at(-1)?.status !== 'crash')
    runs.push(simulate(createRun, step, record, start > 0 ? -9 : 9))
  for (const frames of runs) {
    if (!frames.length) continue
    const end = frames.at(-1)
    const time = end.tick / HZ
    const mid = frames[Math.min(frames.length - 1, 3 * HZ)]
    const air = frames.find((f) => f.air > 0.15)
    states.push({ run: mid, mode: 'run', time: mid.tick / HZ, frames })
    if (air) states.push({ run: air, mode: 'run', time: air.tick / HZ, frames })
    if (end.status === 'crash') {
      states.push(
        { run: end, mode: 'coast', time, post: 0.4, frames },
        { run: end, mode: 'coast', time: time + 1.5, post: 1.85, frames },
      )
    } else states.push({ run: end, mode: 'coast', time, post: 0.6, frames })
    states.push({ run: end, mode: 'result', time: time + 3, post: 3, replay: true, frames, shot: 'macro', orbit: 1 })
  }
  states.push({ run: ready, mode: 'ready', time: 0 })
  return states
}
