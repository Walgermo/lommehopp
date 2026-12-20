// One tracker per race. Use simulation time at the two lines on the slope.
// The clock at the fjord belongs to the water solver, even when a ski skims on.
export function checkpointTimes(course) {
  const lines = [course.length / 3, (course.length * 2) / 3]
  const clocks = new Map()
  function sample(r, time) {
    let clock = clocks.get(r.id)
    if (!clock) {
      clock = { s: 0, time: 0, times: [null, null, null] }
      clocks.set(r.id, clock)
    }
    const { times } = clock
    if (time >= clock.time) {
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i]
        if (times[i] != null || clock.s >= line || r.s < line) continue
        const u = (line - clock.s) / (r.s - clock.s)
        times[i] = Math.round(1000 * (clock.time + u * (time - clock.time)))
      }
      if (r.finish != null) times[2] = Math.round(r.finish)
      clock.s = r.s
      clock.time = time
    }
    return times
  }
  return { sample }
}
