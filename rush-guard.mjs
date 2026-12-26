import { EventEmitter } from 'node:events'
import { isIP } from 'node:net'

function client(req, vercel) {
  const forwarded = req.headers['x-vercel-forwarded-for']
  const ip = vercel && typeof forwarded === 'string' && isIP(forwarded)
    ? forwarded : req.socket.remoteAddress
  if (!ip || isIP(ip) !== 6) return ip || 'unknown'
  // Group temporary IPv6 addresses on the same /64. Keep IPv4 peers
  // accepted by a dual-stack listener independent.
  const address = ip.split('%')[0]
  if (address.startsWith('::ffff:') && isIP(address.slice(7)) === 4) return address.slice(7)
  const [prefix, suffix = ''] = address.toLowerCase().split('::')
  const words = prefix ? prefix.split(':') : []
  if (words.length < 4) {
    const end = suffix ? suffix.split(':') : []
    while (words.length + end.length < 8) words.push('0')
    words.push(...end)
  }
  return words.slice(0, 4).map(n => parseInt(n, 16)).join(':')
}

function bucket(capacity, perSecond) {
  let tokens = capacity, last
  return time => {
    tokens = Math.min(capacity, tokens + (time - (last ?? time)) * perSecond / 1000)
    last = time
    if (tokens < 1) return false
    tokens--
    return true
  }
}

const axis = n => n === 0 || n === 1 || n === -1
// Gamepad steering arrives in quarter steps (src/input/levels.js). Tilt stays digital.
const level = n => Number.isFinite(n) && Math.abs(n) <= 1 && Number.isInteger(n * 4)
const lane = n => Number.isFinite(n) && Math.abs(n) <= 1

// Keep the relay protocol small. A client never supplies positions, elapsed
// time, scores, identity or a skier model. Only signed proof carries identity.
function command(msg, mode) {
  const { type } = msg
  switch (type) {
    case 'input': {
      if (mode === 'krasj') {
        const { round, tick, mask } = msg
        if (Number.isSafeInteger(round) && round > 0 && Number.isSafeInteger(tick) && tick >= 0 &&
            Number.isInteger(mask) && mask >= 0 && mask <= 31) return { type, round, tick, mask }
        break
      }
      const { steer, tilt, jump, seq } = msg
      // An optional sequence lets a predicting client match the room's echo.
      if (level(steer) && axis(tilt) && typeof jump === 'boolean')
        return { type, steer, tilt, jump, ...(Number.isSafeInteger(seq) && seq > 0 && { seq }) }
      break
    }
    case 'ready':
      if (mode === 'krasj' && typeof msg.ready === 'boolean') return { type, ready: msg.ready }
      if (typeof msg.ready === 'boolean' && (msg.start === undefined || lane(msg.start)))
        return { type, ready: msg.ready, start: msg.start }
      break
    case 'start':
    case 'leave':
      return { type }
    case 'cup':
      if (mode === 'krasj' && typeof msg.enabled === 'boolean') return { type, enabled: msg.enabled }
      break
    case 'vote':
      if (mode !== 'krasj' && Number.isSafeInteger(msg.seed)) return { type, seed: msg.seed }
      break
    case 'rematch':
      if (mode !== 'krasj' && Number.isSafeInteger(msg.round) && typeof msg.accept === 'boolean')
        return { type, round: msg.round, accept: msg.accept }
  }
}

// Keep this on the ordered browser socket, downstream of any skipped
// relay sends. A new connection always starts with a full state.
function repeatSender(socket, now, lobby = false) {
  const prefix = lobby
    ? '{"type":"state","mode":"rush","phase":"lobby"'
    : '{"type":"state","mode":"krasj","phase":"results"'
  const maxGap = lobby ? 400 : 750
  let previous, lastSent, refreshAt
  return frame => {
    // Other phases and even a different JSON key order fall back to full frames.
    if (!frame.startsWith(prefix)) {
      previous = undefined
      return socket.send(frame)
    }
    // Multi-seat lobbies run at 4 Hz and results at 2 Hz. Refresh after a missed interval and at least
    // every ten seconds even when the state stays completely unchanged.
    const time = now()
    if (frame === previous && time - lastSent < maxGap && time < refreshAt) {
      socket.send('{"type":"same"}')
    } else {
      socket.send(frame)
      previous = frame
      refreshAt = time + 10000
    }
    lastSent = time
  }
}

// Per-worker budgets before any profile lookup or relay. Account separately
// for real upgrades, lobby polling, fresh joins and quick reconnects.
export function rushGuard(now, vercel = process.env.VERCEL === '1' &&
  ['production', 'preview'].includes(process.env.VERCEL_ENV)) {
  const addresses = new Map()
  const opens = bucket(240, 10), stats = bucket(60, 5), joins = bucket(120, 4)
  function allow(req) {
    const time = now()
    const key = client(req, vercel)
    let entry = addresses.get(key)
    if (entry?.active >= 36 || (!entry && addresses.size >= 4096)) return
    if (!entry) {
      entry = { active: 0, open: bucket(96, 2), stats: bucket(24, 1), join: bucket(30, 0.5) }
    }
    if (!entry.open(time) || !opens(time)) return
    addresses.set(key, entry)
    entry.last = time
    return entry
  }
  function sweep() {
    const before = now() - 60000
    for (const [key, entry] of addresses) {
      if (!entry.active && entry.last <= before) addresses.delete(key)
    }
  }
  function attach(socket, entry) {
    entry.active++
    socket.alive = true
    const heartbeat = bucket(8, 1)
    socket.on('ping', () => {
      if (!heartbeat(now())) socket.terminate()
    })
    socket.on('pong', () => {
      if (!heartbeat(now())) socket.terminate()
      else socket.alive = true
    })
    socket.on('error', () => socket.terminate())
    const peer = Object.assign(new EventEmitter(), { send: socket.send.bind(socket) })
    for (const prop of ['readyState', 'bufferedAmount'])
      Object.defineProperty(peer, prop, { get: () => socket[prop] })
    for (const method of ['pause', 'resume', 'close', 'terminate'])
      peer[method] = socket[method].bind(socket)
    let first = true, proof = false, mode
    const budget = bucket(60, 15)
    const timeout = setTimeout(() => socket.terminate(), 5000).unref()
    socket.once('close', () => {
      clearTimeout(timeout)
      entry.active--
      peer.emit('close')
    })
    socket.on('message', (data, binary) => {
      const time = now()
      if (socket.readyState !== 1) return
      if (binary || !budget(time)) return socket.close(1008)
      let msg
      try { msg = JSON.parse(data) } catch { return socket.close(1007) }
      if (!msg || typeof msg !== 'object') return socket.close(1008)
      if (first) {
        first = false
        clearTimeout(timeout)
        // A distinct opcode prevents older room servers from treating a
        // Krasj join as a request to enter a Fjordrush lobby.
        const { room, resume, token, color, start } = msg
        if (msg.type === 'join-krasj') mode = 'krasj'
        const type = mode ? 'join' : msg.type
        if (msg.mode !== undefined && msg.mode !== (mode ?? 'rush')) return socket.close(1008)
        if (type === 'stats' && entry.stats(time) && stats(time))
          return peer.emit('message', '{"type":"stats"}', false)
        if (type !== 'join' || typeof room !== 'string' ||
          (room !== 'public' && room !== 'new' && !/^[a-z0-9]{6}$/i.test(room)))
          return socket.close(1008)
        if (mode === 'krasj' && msg.sameResults === true) peer.send = repeatSender(socket, now)
        if (!mode && msg.sameLobby === true) peer.send = repeatSender(socket, now, true)
        if (resume) {
          if (resume !== true || typeof token !== 'string' || room === 'new' || room === 'public')
            return socket.close(1008)
          return peer.emit('message', JSON.stringify({ type, mode, room, resume, token }), false)
        }
        if (!entry.join(time) || !joins(time)) return socket.close(1008)
        proof = true
        return peer.emit('message', JSON.stringify({ type, mode, room,
          color: typeof color === 'string' && /^#[a-f\d]{6}$/i.test(color) ? color : undefined,
          start: lane(start) ? start : 0,
        }), false)
      }
      if (proof && msg.type === 'profile' && typeof msg.ticket === 'string') {
        proof = false
        return peer.emit('message', JSON.stringify({ type: 'profile', ticket: msg.ticket }), false)
      }
      const packet = command(msg, mode)
      if (!packet) return socket.close(1008)
      peer.emit('message', JSON.stringify(packet), false)
    })
    return peer
  }
  return { allow, sweep, attach }
}
