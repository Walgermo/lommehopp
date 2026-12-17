// One director per viewer. Cut on the race clock, independent of frame rate
// and packet jitter. Manual picks last until the rider leaves or the heat ends.
export function createSpectator() {
  let pinned, shot, until
  function select(id) {
    pinned = id
    shot = null
  }
  function follow({ riders, time }, myId, reduced) {
    if (pinned != null) {
      if (riders.some((r) => r.id === pinned && !r.dnf)) return { id: pinned }
      select(null)
    }
    const me = riders.find((r) => r.id === myId && !r.dnf)
    if (me && (me.finish == null || time < me.finish / 1000 + 1.65 || reduced)) return { id: me.id }

    const current = riders.find((r) => r.id === shot?.id && !r.dnf)
    if (current && (reduced || (current.finish == null ? time < until : time < current.finish / 1000 + 1))) {
      return reduced ? { id: current.id } : shot
    }
    const live = riders.filter((r) => !r.dnf && r.finish == null).sort((a, b) => b.s - a.s)
    if (!live.length) return { id: current?.id ?? me?.id ?? riders.find((r) => !r.dnf)?.id }

    // Prefer tight chases. If the pack has stretched out, cover the leader.
    let target = live[0],
      partner,
      closest = 24
    for (let i = 0; i < live.length; i++) {
      for (let j = i + 1; j < live.length; j++) {
        const gap = Math.hypot(live[i].s - live[j].s, live[i].x - live[j].x)
        if (gap < closest) {
          closest = gap
          target = live[j]
          partner = live[i].id
        }
      }
    }
    until = time + 4.5
    shot = { id: target.id, partner, angle: reduced ? null : shot?.angle === 'drone' ? 'action' : 'drone' }
    return shot
  }
  return { select, follow }
}

// Freeze the exact server contacts even if both arrived in one packet.
// Spend at most 450 ms holding so the second splash always has time to play.
export function finishClock(clip, elapsed) {
  const at = Math.max(0, Math.min(elapsed, clip.duration))
  const time = clip.start + at * clip.rate
  if (clip.contact == null || time < clip.contact) return time
  const first = clip.contact
  const second = clip.secondContact
  const hold = 0.225 * clip.rate
  if (time <= first + hold) return first
  if (time < second + hold) return time - hold
  return Math.max(second, time - hold * 2)
}
