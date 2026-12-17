// The simulation decides when drag changes. Match its draft flag to the
// nearest ski in front, allowing a little movement between server ticks.
const eligible = (r) => r && !r.dnf && !r.fall && r.finish == null && !r.skim && r.v > 5

export function createSlipstream() {
  const cue = { leader: null, pull: 0, passAt: -Infinity, side: 0 }
  let lastTime = -Infinity, targetId, lastDraft
  return (riders, focus, time) => {
    const dt = time - lastTime
    lastTime = time
    cue.leader = null
    const onCourse = eligible(focus)
    if (!onCourse || dt < 0 || dt > 0.25) {
      targetId = null
      cue.pull = 0
      cue.passAt = -Infinity
      if (!onCourse) return cue
    }

    let gap = 9.6
    for (const r of riders) {
      if (r === focus) continue
      if (!eligible(r)) {
        if (r.id === targetId) targetId = null
        continue
      }
      const ds = r.s - focus.s
      const dx = r.x - focus.x
      if (focus.draft && ds > 0.7 && ds < gap && Math.abs(dx) < 1.7 && Math.abs(focus.air - r.air) < 1.5) {
        cue.leader = r
        gap = ds
      }
      // A genuine pass needs daylight between the skis. Don't reward
      // a lateral exit, a momentary overlap or a rival's crash.
      if (
        r.id === targetId &&
        ds < -0.35 &&
        ds > -5 &&
        Math.abs(dx) < 4 &&
        time - lastDraft < 1.2 &&
        time - cue.passAt > 0.9
      ) {
        cue.passAt = time
        cue.side = Math.tanh(dx)
        targetId = null
      }
    }
    if (cue.leader) {
      targetId = cue.leader.id
      lastDraft = time
    }
    const level = cue.leader ? Math.min(1, 0.4 + (9.6 - gap) * 0.08) : 0
    if (dt > 0 && dt <= 0.25) cue.pull += (level - cue.pull) * (1 - Math.exp(-dt * (level ? 6 : 14)))
    else if (dt !== 0) cue.pull = level * 0.25
    return cue
  }
}
