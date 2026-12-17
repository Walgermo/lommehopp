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

export function connect(join, { welcome, update, retry, error, authorize, activity }) {
  const url = endpoint()
  let looks
  let ws,
    attempt = 0,
    timer,
    deadline,
    closed = false
  function stop() {
    closed = true
    clearTimeout(timer)
    clearTimeout(deadline)
    ws?.close()
  }
  function fail(text) {
    stop()
    error(text)
  }
  function send(packet) {
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(packet))
  }
  function open() {
    try {
      ws = new WebSocket(url)
    } catch {
      return fail('Kan ikke åpne forbindelsen til romserveren.')
    }
    // A dead network may leave the browser socket OPEN for minutes. The room
    // emits state at least every 250 ms. Resume without waiting for TCP close.
    function disconnect(e) {
      clearTimeout(deadline)
      const stale = ws
      ws = null
      stale.onopen = stale.onmessage = stale.onclose = null
      stale.close()
      if (closed) return
      if ((!join.token && !e?.missing) || e?.code === 1000 || ++attempt > 5)
        return fail(e?.missing ? 'Fant ikke rommet. Sjekk koden eller opprett et nytt rom.' : 'Mistet forbindelsen til rommet. Prøv å bli med på nytt.')
      retry()
      timer = setTimeout(open, attempt * 200)
    }
    deadline = setTimeout(disconnect, attempt ? 1400 : 8000)
    ws.onclose = disconnect
    ws.onopen = () => send(join)
    ws.onmessage = (e) => {
      if (closed) return
      const m = JSON.parse(e.data)
      if (m.type === 'missing') return disconnect({ missing: true })
      if (m.type === 'error') return fail(m.message)
      if (m.type === 'stats') return activity?.(m)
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
            if (!closed && ws === socket) send({ type: 'profile', ticket })
          })
          .catch((err) => {
            if (!closed && ws === socket) fail(err.message)
          })
        return
      }
      deadline = setTimeout(disconnect, 2200)
      if (m.type === 'welcome') {
        attempt = 0
        join = { ...join, room: m.room, token: m.token, resume: true }
        welcome(m)
      }
      if (m.type === 'state') update({ ...m, looks })
    }
  }
  open()
  return { send, stop }
}

// Advance through two consecutive server snapshots. Never slide a fallen
// player backwards across the course on respawn or interpolate past contact.
export function between(previous, current, dt) {
  if (!previous || previous.round !== current.round || previous.phase !== 'race') return current
  const span = current.time - previous.time
  if (span <= 0 || span > 0.24) return current
  const t = Math.min(1, dt / span)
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
