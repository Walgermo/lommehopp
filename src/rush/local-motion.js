import { between } from './client.js'

// Local races (practice and time trial) step at 60 Hz like the room. Draw
// them through the same snapshot blend as network play, between the state
// before and after the last step, so 1/2/3-step frames no longer judder.
// Only one step back is ever blended; a seek, restart or pause snaps.
export function localMotion() {
  let previous = null
  return {
    before(race) {
      previous = {
        phase: 'race',
        tick: race.tick,
        time: race.time,
        riders: race.riders.map((r) => ({ ...r })),
      }
    },
    sample(frame, alpha) {
      if (!previous || previous.tick + 1 !== frame.tick) return frame
      previous.round = frame.round
      return between(previous, frame, Math.min(1, alpha) * (frame.time - previous.time))
    },
  }
}
