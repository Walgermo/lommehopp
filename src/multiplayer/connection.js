// Reconnect only this tab, never copy the bearer token into an invitation.
export function endpoint() {
  const url = new URL(import.meta.env?.VITE_RUSH_URL || '/ws/rush', location.href)
  if (url.protocol === 'http:') url.protocol = 'ws:'
  if (url.protocol === 'https:') url.protocol = 'wss:'
  return url
}

const grace = 15000
const seatKey = (mode) => 'lh-' + mode + '-resume'

// Only pagehide parks a seat. A shared link or a new tab must never take it.
export function takeSeat(room, profileId, navigation, mode = 'rush') {
  const resumeKey = seatKey(mode)
  try {
    const seat = JSON.parse(sessionStorage.getItem(resumeKey))
    sessionStorage.removeItem(resumeKey)
    if (
      (navigation === 'reload' || navigation === 'back_forward') &&
      profileId &&
      seat?.profileId === profileId &&
      room === seat.room &&
      seat.server === endpoint().href &&
      Date.now() < seat.until
    )
      return seat
  } catch {
    /* Private browsing can disable storage. */
  }
}

export function connectRoom(join, { welcome, update, retry, error, authorize, auxiliary, profileId, seat }) {
  const mode = join.mode ?? 'rush'
  const resumeKey = seatKey(mode)
  const url = endpoint()
  if (seat)
    join = {
      type: join.type ?? 'join',
      ...(join.mode && { mode: join.mode }),
      room: seat.room,
      token: seat.token,
      resume: true,
    }
  join = mode === 'krasj' ? { ...join, sameResults: true } : { ...join, sameLobby: true }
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
        sessionStorage.setItem(
          resumeKey,
          JSON.stringify({
            room: join.room,
            token: join.token,
            profileId,
            server: url.href,
            until: until ?? Date.now() + grace,
          }),
        )
      } catch {
        /* In-memory reconnect still works when storage is blocked. */
      }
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
        return fail(
          e?.missing
            ? 'Fant ikke rommet. Sjekk koden eller opprett et nytt rom.'
            : 'Mistet forbindelsen til rommet. Prøv å bli med på nytt.',
        )
      if (join.token) until ??= Date.now() + grace
      const left = until ? until - Date.now() : Infinity
      if (left <= 0) return fail('Tiden for å koble til igjen er ute. Bli med på nytt.')
      retry(until ? Math.ceil(left / 1000) : undefined)
      timer = setTimeout(open, Math.min(attempt * 200, 1000, left))
    }
    deadline = setTimeout(disconnect, until ? Math.min(2200, until - Date.now()) : attempt ? 1400 : 8000)
    let hasResults = false, lobbyFrame
    ws.onclose = disconnect
    ws.onopen = () => ws.send(JSON.stringify(join))
    ws.onmessage = (e) => {
      if (closed) return
      // Keep the original wire text per socket. Reparse repeats so every
      // update still gets fresh objects, even if a handler mutates its input.
      let m = JSON.parse(e.data)
      if (mode === 'rush') {
        if (m.type === 'same') {
          if (!lobbyFrame) return
          m = JSON.parse(lobbyFrame)
        } else {
          lobbyFrame = joined && m.type === 'state' && m.phase === 'lobby' ? e.data : undefined
        }
      }
      // An unchanged podium is still a heartbeat. Never accept one as
      // a replacement for the first full snapshot after reconnecting.
      if (m.type === 'same' && mode === 'krasj') {
        if (!hasResults) return
        clearTimeout(deadline)
        deadline = setTimeout(disconnect, 2200)
        return
      }
      if (m.type === 'missing') return disconnect({ missing: true })
      if (m.type === 'error') return fail(m.message)
      if (!['profile', 'welcome', 'state'].includes(m.type)) return auxiliary?.(m)
      clearTimeout(deadline)
      if (m.type === 'profile') {
        if (!authorize || join.token)
          return fail(mode === 'rush' ? 'Fjordrush krever spillerprofil.' : 'Krasj krever spillerprofil.')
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
      if ((m.mode ?? 'rush') !== mode) return fail('Romserveren er ikke oppdatert. Prøv på nytt.')
      if (m.type === 'welcome') {
        attempt = 0
        joined = true
        until = undefined
        join = { ...join, room: m.room, token: m.token, resume: true }
        welcome(m)
      }
      if (m.type === 'state' && joined) {
        hasResults = false
        update(m)
        hasResults = mode === 'krasj' && m.phase === 'results'
      }
    }
  }
  open()
  return { send, stop, park }
}
