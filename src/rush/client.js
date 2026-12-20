import { blendContact, sampleFinish } from './joints.js'
// Reconnect only this tab, never copy the bearer token into an invitation.
function endpoint() {
  const url = new URL(import.meta.env?.VITE_RUSH_URL || '/ws/rush', location.href)
  if (url.protocol === 'http:') url.protocol = 'ws:'
  if (url.protocol === 'https:') url.protocol = 'wss:'
  return url
}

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

const grace = 15000
const resumeKey = 'lh-rush-resume'

// Only pagehide parks a seat. A shared link or a new tab must never take it.
export function takeSeat(room, profileId, navigation) {
  try {
    const seat = JSON.parse(sessionStorage.getItem(resumeKey))
    sessionStorage.removeItem(resumeKey)
    if (
      (navigation === 'reload' || navigation === 'back_forward') &&
      profileId && seat?.profileId === profileId && room === seat.room &&
      seat.server === endpoint().href && Date.now() < seat.until
    ) return seat
  } catch { /* Private browsing can disable storage. */ }
}

export function connect(join, { welcome, update, retry, error, authorize, activity, profileId, seat }) {
  const url = endpoint()
  if (seat) join = { type: 'join', room: seat.room, token: seat.token, resume: true }
  let looks, rivals
  let ws,
    attempt = 0,
    until = seat?.until,
    joined = false,
    timer,
    deadline,
    closed = false
  function close() {
    closed = true
    clearTimeout(timer)
    clearTimeout(deadline)
    ws?.close()
  }
  function stop() {
    send({ type: 'leave' })
    close()
  }
  function park() {
    if (!closed && join.token && profileId) {
      try {
        sessionStorage.setItem(resumeKey, JSON.stringify({
          room: join.room, token: join.token, profileId, server: url.href, until: until ?? Date.now() + grace,
        }))
      } catch { /* In-memory reconnect still works when storage is blocked. */ }
    }
    close()
  }
  function fail(text) {
    close()
    error(text)
  }
  function send(packet) {
    if (joined && ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(packet))
  }
  function open() {
    if (closed) return
    if (until && Date.now() >= until) return fail('Tiden for å koble til igjen er ute. Bli med på nytt.')
    try {
      ws = new WebSocket(url)
    } catch {
      return fail('Kan ikke åpne forbindelsen til romserveren.')
    }
    // A dead network may leave the browser socket OPEN for minutes. The room
    // emits state at least once a second. Resume without waiting for TCP close.
    function disconnect(e) {
      clearTimeout(deadline)
      joined = false
      const stale = ws
      ws = null
      stale.onopen = stale.onmessage = stale.onclose = null
      stale.close()
      if (closed) return
      attempt++
      if ((!join.token && (!e?.missing || attempt > 5)) || e?.code === 1000)
        return fail(e?.missing ? 'Fant ikke rommet. Sjekk koden eller opprett et nytt rom.' : 'Mistet forbindelsen til rommet. Prøv å bli med på nytt.')
      if (join.token) until ??= Date.now() + grace
      const left = until ? until - Date.now() : Infinity
      if (left <= 0) return fail('Tiden for å koble til igjen er ute. Bli med på nytt.')
      retry(until ? Math.ceil(left / 1000) : undefined)
      timer = setTimeout(open, Math.min(attempt * 200, 1000, left))
    }
    deadline = setTimeout(disconnect, until ? Math.min(2200, until - Date.now()) : attempt ? 1400 : 8000)
    ws.onclose = disconnect
    ws.onopen = () => ws.send(JSON.stringify(join))
    ws.onmessage = (e) => {
      if (closed) return
      const m = JSON.parse(e.data)
      if (m.type === 'missing') return disconnect({ missing: true })
      if (m.type === 'error') return fail(m.message)
      if (m.type === 'stats') return activity?.(m)
      if (m.type === 'rivals') {
        rivals = m.rivals
        return
      }
      if (m.type === 'looks') {
        looks = m.looks
        return
      }
      clearTimeout(deadline)
      if (m.type === 'profile') {
        if (!authorize || join.token) return fail('Fjordrush krever spillerprofil.')
        const socket = ws
        deadline = setTimeout(disconnect, 13500)
        authorize(m.challenge)
          .then((ticket) => {
            if (!closed && ws === socket && socket.readyState === WebSocket.OPEN)
              socket.send(JSON.stringify({ type: 'profile', ticket }))
          })
          .catch((err) => {
            if (!closed && ws === socket) fail(err.message)
          })
        return
      }
      deadline = setTimeout(disconnect, 2200)
      if (m.type === 'welcome') {
        attempt = 0
        joined = true
        until = undefined
        join = { ...join, room: m.room, token: m.token, resume: true }
        welcome(m)
      }
      if (m.type === 'state') {
        if (m.phase !== 'results') rivals = undefined
        update({ ...m, looks, rivals })
      }
    }
  }
  open()
  return { send, stop, park }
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
