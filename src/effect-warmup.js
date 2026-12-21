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
 * The scene.draw argument lists to warm, in order.
 * @param {object} sim
 * @param {(x: number) => object} sim.createRun
 * @param {(run: object, input: number) => void} sim.step
 * @param {(run: object, previous: object | undefined, windTime: number) => object} sim.record
 * @param {number} sim.start Start placement of the player's run.
 * @param {boolean} [sim.jump]
 */
export function warmupStates({ createRun, step, record, start, jump = false }) {
  const ready = createRun(start)
  const states = [[ready, 'ready', 0]]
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
    states.push([mid, 'run', mid.tick / HZ, 0, false, frames])
    if (air) states.push([air, 'run', air.tick / HZ, 0, false, frames])
    if (end.status === 'crash') {
      states.push([end, 'coast', time, 0.4, false, frames], [end, 'coast', time + 1.5, 1.85, false, frames])
    } else states.push([end, 'coast', time, 0.6, false, frames])
    states.push([end, 'result', time + 3, 3, true, frames, 'macro', 1])
  }
  states.push([ready, 'ready', 0])
  return states
}
