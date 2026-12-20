import { HZ, createRun, lips, step } from './physics.js'

export const cameras = { auto: 'Auto', drone: 'Drone', action: 'Action', side: 'Side' }

// Horizontal speed is constant in flight. Work back from the measured
// contact to the lip, including the fractional tick at either end.
function edit(run, highlights) {
  const jumps = run.landings.map(({ time, s, v }, i) => ({
    i,
    start: time - (s - lips[i]) / v,
    end: time,
    result: run.results[i],
  }))
  // In a tie, feature the larger jump. A clean straight run still gets a reel.
  const best = jumps.reduce((a, b) => (a.result.points > b.result.points ? a : b))
  const clips = []
  let duration = 0
  for (const jump of jumps) {
    const { start, end, i } = jump
    const feature = highlights && jump === best
    const from = highlights ? start - 0.86 : (clips.at(-1)?.to ?? 0)
    const to = highlights ? end + 0.87 : i === jumps.length - 1 ? run.tick / HZ : end + 1.26
    // Speed changes around the middle of the trick and through impact.
    let cursor = from
    function add(until, speed) {
      clips.push({ jump, from: cursor, to: until, at: duration, speed, feature })
      duration += (until - cursor) / speed
      cursor = until
    }
    if (feature) {
      const mid = (start + end) / 2
      add(mid - 0.36, 1)
      add(mid + 0.36, 0.5)
      add(end - 0.27, 1)
      add(end + 0.32, 0.4)
    }
    add(to, 1)
  }
  return { clips, duration }
}

function shot(jump, time) {
  const { start, end, i } = jump
  if (time < start - 1.04) return 'drone'
  if (time < start + 0.26) return i === 1 ? 'drone' : 'action'
  if (time < end - 0.39) return i === 1 ? 'side' : 'drone'
  return i === 1 ? 'action' : 'side'
}

// Rewind by rebuilding only the simulation, never the live score, snow
// history or network ticket. Keep one object identity for audio events.
export function replay(run, inputs, highlights) {
  const { clips, duration } = edit(run, highlights)
  const frame = createRun()
  let index = 0
  let previous
  function seek(position, choice = 'auto', reduced = false) {
    const at = Math.max(0, Math.min(position, duration))
    const clip = clips.findLast((entry) => at >= entry.at)
    const { jump, speed, feature } = clip
    const time = clip.from + (at - clip.at) * speed
    const tick = Math.min(run.tick, Math.round(time * HZ))
    const cut = previous === undefined || tick < frame.tick || (highlights && previous !== jump)
    if (tick < frame.tick) {
      Object.assign(frame, createRun())
      index = 0
    }
    while (frame.tick < tick) {
      if (inputs[index]?.[0] === frame.tick) index++
      step(frame, inputs[index - 1]?.[1] ?? 0)
    }
    previous = jump
    const camera = choice === 'auto' ? (reduced ? 'side' : shot(jump, time)) : choice
    return { jump, camera, cut, speed, feature }
  }
  return { duration, frame, seek }
}

// Reuse the replay timeline so a practice jump inherits switch stance,
// approach speed and multiplier, but never owns the original input log.
export function practiceJump(run, inputs, index) {
  const { time, s, v } = run.landings[index]
  const start = time - (s - lips[index]) / v
  const movie = replay(run, inputs, false)
  movie.seek(start - 1.35)
  const release = inputs.findLast(
    ([tick, mask], i) => tick >= start * HZ && tick < time * HZ && !(mask & 15) && inputs[i - 1]?.[1] & 15,
  )
  return { run, index, frame: movie.frame, lastRelease: release ? release[0] / HZ - start : null }
}
