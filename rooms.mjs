import { raceStats } from './rush-stats.mjs'
import { randomBytes, randomInt } from 'node:crypto'
import { WebSocket, WebSocketServer } from 'ws'
import { verifyRush } from './rush-auth.mjs'
import { nickname } from './src/nickname.js'
import { dailySeed } from './src/freeride.js'
import { createCourse } from './src/rush/course.js'
import { createRace, stepRace } from './src/rush/race.js'

const CAPACITY = 12
const GRACE = 5000
const axis = (n) => Number.isFinite(n) && Math.abs(n) <= 1
const seed = () => randomInt(100000, 1000000)
const code = () => Array.from({ length: 6 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[randomInt(32)]).join('')
const open = (peer) => peer?.readyState === WebSocket.OPEN

// Only the room sees connections, reconnect credentials and raw inputs.
function publicPlayer({ id, name, color, start, ready, spectator, peer, wins, streak, vote }) {
  return { id, name, color, start, ready, spectator, connected: open(peer), wins, streak, vote }
}
// Keep centimetre-scale movement smooth without sending full floating-point
// strings for every coordinate of every rider. Finish times stay exact.
const compact = (v) => Math.round(v * 1000) / 1000
function publicRider(r) {
  return {
    id: r.id,
    name: r.name,
    color: r.color,
    x: compact(r.x),
    y: compact(r.y),
    s: compact(r.s),
    v: compact(r.v),
    vx: compact(r.vx),
    vy: compact(r.vy),
    lean: compact(r.lean),
    tilt: compact(r.tilt),
    yaw: compact(r.yaw),
    roll: compact(r.roll),
    shock: compact(r.shock),
    load: compact(r.load),
    snowRoll: compact(r.snowRoll ?? 0),
    sink: compact(r.sink),
    edgeDepth: compact(r.edgeDepth),
    throwL: compact(r.throwL),
    throwR: compact(r.throwR),
    ...(r.joints && { joints: r.joints, touch: r.touch }),
    air: compact(r.air),
    fall: compact(r.fall),
    draft: r.draft,
    finish: r.finish,
    finishX: r.finishX,
    finishS: r.finishS,
    ...(r.skim && { skim: compact(r.skim) }),
    ...(r.wake && { wake: compact(r.wake) }),
    stats: r.stats,
    ...(r.closeBonus && { closeBonus: r.closeBonus }),
    spin: compact(r.spin ?? 0),
    dnf: !!r.dnf,
  }
}

class Room {
  constructor(key, isPublic, today) {
    this.key = key
    this.isPublic = isPublic
    this.players = new Map()
    this.inputs = new Map()
    this.phase = 'lobby'
    this.round = 1
    this.today = today
    this.seed = isPublic ? today() : seed()
    this.choices = []
    this.nextUpdate = 0
  }

  join(peer, data, now, profile) {
    let player = data.resume && [...this.players.values()].find((p) => p.token === data.token)
    if (player && player.until <= now) player = null
    if (data.resume && !player) return 'Tiden for å koble til igjen er ute. Bli med på nytt.'
    if (player) {
      const previous = player.peer
      player.peer = peer
      player.until = Infinity
      previous?.close(1000, 'Ny tilkobling')
    } else {
      if (!profile) return 'Fjordrush krever spillerprofil.'
      if (this.players.size >= CAPACITY) return 'Rommet er fullt.'
      const base = nickname(profile.name)
      if (!base) return 'Velg et navn på 1–16 tegn med minst én bokstav eller ett tall.'
      let name = base
      for (
        let i = 2;
        [...this.players.values()].some((p) => p.name.toLowerCase() === name.toLowerCase());
        i++
      ) {
        name = base.slice(0, 13) + '-' + i
      }
      const color =
        typeof data.color === 'string' && /^#[a-f\d]{6}$/i.test(data.color) ? data.color : '#ef3720'
      player = {
        id: randomBytes(8).toString('hex'),
        profile: profile.id,
        look: profile.look,
        token: randomBytes(24).toString('base64url'),
        name,
        color,
        start: axis(data.start) ? data.start : 0,
        peer,
        until: Infinity,
        ready: this.phase === 'results' || (this.isPublic && this.phase === 'lobby'),
        spectator: this.phase === 'race',
        streak: 0,
        wins: 0,
        vote: null,
      }
      this.players.set(player.id, player)
    }
    if (this.isPublic && !this.hostId) this.hostId = player.id
    this.inputs.delete(player.id)
    peer.send(JSON.stringify({ type: 'welcome', room: this.key, id: player.id, token: player.token }))
    // Designs change only on entry. Never repeat wardrobe data on each physics tick.
    const looks = {}
    for (const p of this.players.values()) if (p.look) looks[p.id] = p.look
    const packet = JSON.stringify({ type: 'looks', looks })
    for (const p of this.players.values()) if (open(p.peer)) p.peer.send(packet)
    this.nextUpdate = 0
    return player
  }

  beginCountdown(now) {
    this.phase = 'countdown'
    this.end = now + 3000
    this.nextUpdate = 0
  }

  receive(player, msg, now) {
    if (msg.type === 'start' && this.isPublic && this.phase === 'lobby') {
      if (player.id !== this.hostId || !player.ready) return
      const rival = [...this.players.values()].some(p => p !== player && p.ready && open(p.peer))
      if (rival) this.beginCountdown(now)
      return
    }
    if (msg.type === 'input' && this.phase === 'race' && !player.spectator) {
      const { steer, tilt, jump } = msg
      if (!axis(steer) || !axis(tilt) || typeof jump !== 'boolean') return
      // Preserve a short jump press across multiple packets in a simulation step.
      this.inputs.set(player.id, { steer, tilt, jump: jump || !!this.inputs.get(player.id)?.jump })
    } else if (msg.type === 'ready' && this.phase !== 'race' && typeof msg.ready === 'boolean') {
      player.ready = msg.ready
      if (axis(msg.start)) player.start = msg.start
    } else if (msg.type === 'vote' && this.phase === 'results' && this.choices.includes(msg.seed)) {
      player.vote = msg.seed
    }
  }

  finish(now) {
    const riders = this.race.riders
    const best = Math.min(...riders.map((r) => r.finish ?? Infinity))
    for (const r of riders) {
      if (r.finish === null) r.dnf = true
      const p = this.players.get(r.id)
      if (!p) continue
      if (r.finish === best) {
        p.wins++
        p.streak++
      } else p.streak = 0
    }
    this.phase = 'results'
    this.end = now + 15000
    this.nextUpdate = 0
    for (const p of this.players.values()) p.ready = open(p.peer)
    if (this.isPublic) return
    let challenger = seed()
    while (challenger === this.seed) challenger = seed()
    this.choices = [this.seed, challenger]
  }

  advance(now) {
    for (const p of this.players.values()) {
      if (p.until > now) continue
      const rider = this.race?.riders.find((r) => r.id === p.id)
      if (rider && rider.finish === null) rider.dnf = true
      this.players.delete(p.id)
      this.inputs.delete(p.id)
      this.nextUpdate = 0
    }
    if (!this.players.size) return
    const players = [...this.players.values()]
    const ready = players.filter((p) => p.ready && open(p.peer))
    if (this.phase === 'results' && now >= this.end) {
      const votes = (which) => players.filter((p) => open(p.peer) && p.vote === this.choices[which]).length
      if (votes(1) > votes(0)) this.seed = this.choices[1]
      for (const p of players) {
        p.vote = null
        p.spectator = false
      }
      this.choices = []
      this.race = null
      this.round++
      this.phase = 'lobby'
      this.nextUpdate = 0
    }
    // Freeze the course from countdown through results, even across midnight.
    if (this.isPublic && this.phase === 'lobby') this.seed = this.today()
    if (!this.isPublic && this.phase === 'lobby' && ready.length >= 2) this.beginCountdown(now)
    if (this.phase === 'countdown') {
      if (ready.length < 2 || (this.isPublic && !ready.some(p => p.id === this.hostId))) {
        this.phase = 'lobby'
        this.nextUpdate = 0
      } else if (now >= this.end) {
        for (const p of players) {
          p.spectator = !ready.includes(p)
          if (p.spectator) p.streak = 0
        }
        this.phase = 'race'
        this.race = createRace(createCourse(this.seed), ready.map(publicPlayer))
        this.inputs.clear()
        this.start = this.end
        this.end = this.start + 120000
        this.nextUpdate = 0
      }
    }
    if (this.phase === 'race') {
      const race = this.race
      // Anchor to the monotonic clock. Bound catch-up work per loop after a stall.
      const target = Math.min(Math.floor(((now - this.start) * 60) / 1000), race.tick + 60)
      while (race.tick < target) {
        stepRace(race, this.inputs)
        for (const input of this.inputs.values()) input.jump = false
        for (const r of race.riders) {
          if (r.finish !== null) this.end = Math.min(this.end, this.start + r.finish + 20000)
        }
        if (
          race.time * 1000 >= this.end - this.start ||
          race.riders.every((r) => r.dnf || r.finish !== null)
        ) {
          this.finish(now)
          break
        }
      }
    }
    if (this.nextUpdate > now) return
    const interval = this.phase === 'race' ? 1000 / 15 : this.phase === 'lobby' ? 250 : 100
    this.nextUpdate = (this.nextUpdate < now - interval ? now : this.nextUpdate) + interval
    const frame = JSON.stringify({
      type: 'state',
      phase: this.phase,
      seed: this.seed,
      daily: this.isPublic,
      hostId: this.hostId,
      round: this.round,
      time: this.race?.time ?? 0,
      remaining: this.phase === 'lobby' ? 0 : Math.max(0, (this.end - now) / 1000),
      choices: this.choices,
      players: players.map(publicPlayer),
      riders: this.race?.riders.map(publicRider) ?? [],
      slides: this.race?.slides.map(({ x, s, r }) => ({ x, s, r })) ?? [],
    })
    for (const { peer } of players) {
      if (open(peer) && peer.bufferedAmount < 65536) peer.send(frame)
    }
  }
}

// Keep this endpoint independent of the solo score store and Vite's HMR socket.
export function attachRush(
  server,
  {
    now = () => performance.now(),
    wallTime = Date.now,
    origins,
    rushKey = server.rushKey,
    vault = server.rushVault,
    path = '/ws/rush',
  } = {},
) {
  const ws = new WebSocketServer({ noServer: true, maxPayload: 1024, perMessageDeflate: false })
  const rooms = new Map()
  const activity = raceStats(vault, wallTime)
  async function report(peers) {
    let online = 0, racing = 0
    for (const room of rooms.values()) {
      for (const player of room.players.values()) {
        if (!open(player.peer)) continue
        online++
        if (room.phase === 'race' && !player.spectator &&
          room.race.riders.some(r => r.id === player.id && r.finish == null && !r.dnf)) racing++
      }
    }
    let history
    try { history = await activity.read() } catch { /* Keep live counts if storage is unavailable. */ }
    const message = JSON.stringify({ type: 'stats', online, racing, ...history })
    for (const peer of peers) if (open(peer)) peer.send(message)
  }
  const extraOrigins = (process.env.RUSH_ORIGINS ?? '').split(',').map((s) => s.trim())
  function upgrade(req, socket, head) {
    if (req.url.split('?')[0] !== path || req.headers['sec-websocket-protocol'] === 'vite-hmr') {
      if (server.listenerCount('upgrade') === 1) socket.destroy()
      return
    }
    const origin = req.headers.origin
    const host = req.headers.host
    const allowed = origins
      ? origins.includes(origin)
      : !origin ||
        origin === 'https://' + host ||
        origin === 'http://' + host ||
        extraOrigins.includes(origin)
    if (!allowed) {
      return socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
    }
    if (ws.clients.size >= 240) return socket.end('HTTP/1.1 503 Busy\r\nConnection: close\r\n\r\n')
    ws.handleUpgrade(req, socket, head, connect)
  }
  // Share the Oslo calendar lookup across rooms and simulation ticks.
  let minute, mountain
  function today() {
    const ms = wallTime()
    if (minute !== Math.floor(ms / 60000)) {
      minute = Math.floor(ms / 60000)
      mountain = dailySeed(new Date(ms))
    }
    return mountain
  }
  function choose(key) {
    if (key === 'public') {
      // Explicit invitations can spectate. Quick play always gets a starting slot.
      for (const room of rooms.values()) {
        if (room.isPublic && room.phase === 'lobby' && room.players.size < CAPACITY) return room
      }
    } else if (key !== 'new') return rooms.get(key.toUpperCase())
    if (rooms.size >= 64) return
    let id = code()
    while (rooms.has(id)) id = code()
    const room = new Room(id, key === 'public', today)
    rooms.set(id, room)
    return room
  }
  function connect(peer) {
    let challenge,
      pendingJoin,
      verifying = false
    function reject(message) {
      peer.send(JSON.stringify({ type: 'error', message }))
      peer.close(1008)
    }
    let room,
      player,
      received = 0,
      windowStart = now()
    const deadline = setTimeout(() => peer.terminate(), 15000).unref()
    peer.alive = true
    peer.on('pong', () => {
      peer.alive = true
    })
    peer.on('error', () => peer.terminate())
    peer.on('close', () => {
      clearTimeout(deadline)
      if (!player || player.peer !== peer) return
      player.peer = null
      player.until = now() + GRACE
      if (room.hostId === player.id) {
        room.hostId = [...room.players.values()].find(p => open(p.peer))?.id
        if (room.phase === 'countdown') room.phase = 'lobby'
      }
      room.inputs.delete(player.id)
      room.nextUpdate = 0
    })
    peer.on('message', async (raw, binary) => {
      const time = now()
      if (time - windowStart >= 1000) {
        windowStart = time
        received = 0
      }
      if (++received > 180 || binary || !open(peer)) return peer.terminate()
      let msg
      try {
        msg = JSON.parse(raw)
      } catch {
        return peer.close(1007)
      }
      if (!msg || typeof msg !== 'object') return peer.close(1008)
      if (player) {
        if (player.peer === peer) room.receive(player, msg, time)
        return
      }
      if (verifying) return peer.close(1008)
      let profile
      if (pendingJoin) {
        if (msg.type !== 'profile') return peer.close(1008)
        verifying = true
        try {
          profile = verifyRush(await rushKey(), challenge, msg.ticket)
        } catch {
          if (open(peer)) reject('Kunne ikke bekrefte profilen. Prøv igjen.')
          return
        }
        if (!open(peer)) return
        if (!profile) return reject('Ugyldig profilbekreftelse. Prøv på nytt.')
        for (const active of rooms.values()) {
          for (const p of active.players.values()) {
            if (p.profile === profile.id && p.until > now())
              return reject(
                'Profilen er allerede i et løp. Vent fem sekunder etter at du har forlatt rommet.',
              )
          }
        }
        msg = pendingJoin
      } else {
        if (msg.type === 'stats') {
          verifying = true
          await report([peer])
          return peer.close(1000)
        }
        if (msg.type !== 'join' || typeof msg.room !== 'string') return peer.close(1008)
        if (msg.resume && (msg.room === 'new' || msg.room === 'public')) return peer.close(1008)
        // Vercel may route an invitation or reconnect to a different instance.
        // Let the client retry before asking the profile service for a ticket.
        if (msg.room !== 'new' && msg.room !== 'public' && !rooms.has(msg.room.toUpperCase())) {
          peer.send(JSON.stringify({ type: 'missing' }))
          return peer.close(1008)
        }
        if (!msg.resume) {
          if (!rushKey) return reject('Fjordrush krever spillerprofil.')
          pendingJoin = msg
          challenge = randomBytes(24).toString('hex')
          return peer.send(JSON.stringify({ type: 'profile', challenge }))
        }
      }
      room = choose(msg.room)
      const result = room?.join(peer, msg, now(), profile) ?? 'Fant ikke ledig rom. Kontroller romkoden.'
      if (typeof result === 'string') return reject(result)
      player = result
      clearTimeout(deadline)
      if (room.phase === 'lobby') report([...room.players.values()].map(p => p.peer))
    })
  }
  server.on('upgrade', upgrade)
  const loop = setInterval(() => {
    const time = now()
    for (const room of rooms.values()) {
      const before = room.phase
      room.advance(time)
      if (before !== 'race' && room.phase === 'race') {
        const ids = room.race.riders.map(r => room.players.get(r.id).profile)
        activity.start(ids).catch(() => console.warn('Fjordrush stats write failed'))
      }
      if (!room.players.size) rooms.delete(room.key)
    }
  }, 16).unref()
  const statsTimer = setInterval(() => {
    const peers = []
    for (const room of rooms.values()) {
      if (room.phase === 'lobby') for (const p of room.players.values()) if (open(p.peer)) peers.push(p.peer)
    }
    if (peers.length) report(peers)
  }, 4000).unref()
  const heartbeat = setInterval(() => {
    for (const peer of ws.clients) {
      if (!peer.alive) peer.terminate()
      else if (open(peer)) {
        peer.alive = false
        peer.ping()
      }
    }
  }, 10000).unref()
  function shutdown() {
    server.off('upgrade', upgrade)
    server.off('close', shutdown)
    clearInterval(loop)
    clearInterval(heartbeat)
    clearInterval(statsTimer)
    for (const peer of ws.clients) peer.terminate()
    ws.close()
    rooms.clear()
  }
  server.once('close', shutdown)
  return shutdown
}
