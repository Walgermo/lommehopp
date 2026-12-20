import { blendContact, sampleFinish } from './joints.js'
import { connectRoom, endpoint } from '../multiplayer/connection.js'
export { takeSeat } from '../multiplayer/connection.js'

// A one-shot query does not join a room or allocate a player slot.
export function checkActivity(show) {
  const ws = new WebSocket(endpoint())
  const timeout = setTimeout(() => ws.close(), 8000)
  let received = false
  ws.onopen = () => ws.send(JSON.stringify({ type: 'stats' }))
  ws.onmessage = ({ data }) => {
    // An entry preview reply may already be queued when a room takes over.
    if (received) return
    const stats = JSON.parse(data)
    if (stats.type === 'stats') {
      received = true
      show(stats)
    }
  }
  ws.onclose = () => {
    clearTimeout(timeout)
    if (!received) show(null)
  }
  return () => { received = true; ws.close() }
}

export function connect(join, handlers) {
  let looks, rivals
  return connectRoom(join, {
    ...handlers,
    auxiliary(m) {
      if (m.type === 'stats') handlers.activity?.(m)
      if (m.type === 'rivals') rivals = m.rivals
      if (m.type === 'looks') looks = m.looks
    },
    update(m) {
      if (m.phase !== 'results') rivals = undefined
      handlers.update({ ...m, looks, rivals })
    },
  })
}

const maxGap = 0.24
const playbackDelay = 0.08

// Advance through two consecutive server snapshots. Never slide a fallen
// player backwards across the course on respawn or interpolate past contact.
export function between(previous, current, dt) {
  if (!previous || previous.round !== current.round || previous.phase !== 'race') return current
  const span = current.time - previous.time
  if (span <= 0 || span > maxGap) return current
  const t = Math.max(0, Math.min(1, dt / span))
  const time = previous.time + span * t
  const riders = current.riders.map((r, i) => {
    const a = previous.riders[i]
    if (!a || r.id !== a.id) return r
    if (r.finish != null) return sampleFinish(a, r, previous.time, time)
    if ((r.s < a.s && !r.joints) || !!r.joints !== !!a.joints) return r
    const out = { ...r }
    for (const k of ['x', 'y', 's', 'tilt', 'lean', 'vx', 'vy', 'v', 'air']) out[k] = a[k] + (r[k] - a[k]) * t
    blendContact(out, a, r, t)
    if (r.fall && a.fall) out.spin = a.spin + (r.spin - a.spin) * t
    return out
  })
  return { ...current, riders, time }
}

// The room sends 15 snapshots/s. Pace the picture with the browser clock,
// not the arrival of a WebSocket message. Measure variation in transit time
// without assuming that client and server clocks share an epoch.
export function createPlayback() {
  const queue = []
  let offset, jitter, cursor, last, presented, newestStamp
  function reset() {
    queue.length = 0
    presented = undefined
  }
  function push(frame, now) {
    const prev = queue.at(-1)
    const stamp = now / 1000
    const observed = frame.time - stamp
    if (!prev || frame.round !== prev.round || frame.seed !== prev.seed || frame.time - prev.time > maxGap) {
      reset()
      offset = observed
      jitter = 0
      cursor = frame.time - playbackDelay
      last = stamp
    } else {
      if (frame.time <= prev.time) return
      const delta = observed - offset
      offset += delta * 0.1
      jitter += (Math.abs(delta) - jitter) * 0.1
    }
    newestStamp = stamp
    queue.push(frame)
    if (queue.length > 6) queue.shift()
  }
  function sample(now, onPresent) {
    // An ordered socket can deliver a whole backlog after a stall. Once
    // the cursor falls beyond the interpolation window, slewing it at
    // 6% would leave us stuck on the oldest packet for seconds. Re-anchor
    // once per burst, leaving enough history for interpolation.
    const newest = queue.at(-1).time
    if (newest - cursor > maxGap + playbackDelay) {
      cursor = newest - playbackDelay
      offset = newest - newestStamp
      jitter = 0
      last = newestStamp
    }
    const stamp = Math.max(last, now / 1000)
    const dt = stamp - last
    last = stamp
    // Leave one packet plus a small margin. Under jitter allow up to
    // 50 ms more. Slew gently, never predict a collision or water contact.
    const target = stamp + offset - playbackDelay - Math.min(0.05, jitter * 1.5)
    const correction = Math.max(-0.06, Math.min(0.06, (target - cursor - dt) * 3))
    cursor = Math.min(newest, cursor + dt * (1 + correction))
    while (queue.length > 1 && queue[1].time <= cursor) queue.shift()
    const [a, b] = queue
    // Keep cues and sound on the same clock. A burst of packets needs
    // just one HUD update, even after a dropped render frame.
    if (a !== presented) {
      presented = a
      onPresent?.(a)
    }
    if (!b || cursor <= a.time) return { ...a, riders: a.riders.slice() }
    return between(a, b, cursor - a.time)
  }
  return { push, sample, reset }
}
