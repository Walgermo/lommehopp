// Server only. A seat survives a short socket outage, but its bearer token
// rotates after every successful join. A replaced socket cannot play or
// remove the new occupant. Game-specific commands stay in the subclasses.
import { randomBytes } from 'node:crypto'
import { nickname } from '../nickname.js'

const GRACE = 15000
const HOST_IDLE = 20000
const LOBBY_IDLE = 300000
export const open = (peer) => peer?.readyState === 1

export class Room {
  // Optional hooks a mode's room may override.
  /** @returns {object | undefined} extra fields for the welcome message */
  welcomeFields() {
    return undefined
  }
  /** @returns {object | undefined} a private packet for one player, sent ahead of the shared frame */
  privateMessage(_player, _now) {
    return undefined
  }

  constructor(key, isPublic, mode, capacity) {
    this.key = key
    this.isPublic = isPublic
    this.mode = mode
    this.capacity = capacity
    this.players = new Map()
    this.phase = 'lobby'
    this.round = 1
    this.nextUpdate = 0
  }

  join(peer, data, now, profile, token) {
    let player
    if (data.resume) {
      player = [...this.players.values()].find((p) => p.token === data.token)
      if (!player || player.until <= now) return 'Tiden for å koble til igjen er ute. Bli med på nytt.'
      const previous = player.peer
      player.peer = peer
      player.until = Infinity
      previous?.close(1000, 'Ny tilkobling')
    } else {
      if (this.players.size >= this.capacity) return 'Rommet er fullt.'
      const base = nickname(profile.name)
      if (!base) return 'Velg et navn på 1–16 tegn med minst én bokstav eller ett tall.'
      let name = base
      for (
        let i = 2;
        [...this.players.values()].some((p) => p.name.toLowerCase() === name.toLowerCase());
        i++
      ) {
        name = [...base].slice(0, 13).join('') + '-' + i
      }
      player = {
        id: randomBytes(8).toString('hex'),
        profile: profile.id,
        lastAction: now,
        name,
        peer,
        until: Infinity,
        wins: 0,
        ...this.newSeat(data, profile),
      }
      this.players.set(player.id, player)
    }
    if (this.hosted && !this.hostId) this.hostId = player.id
    player.token = token?.(this.key) ?? randomBytes(24).toString('base64url')
    peer.send(
      JSON.stringify({
        type: 'welcome',
        mode: this.mode,
        room: this.key,
        id: player.id,
        token: player.token,
        ...this.welcomeFields?.(),
      }),
    )
    this.nextUpdate = 0
    return player
  }

  detach(player, leaving, now) {
    player.peer = null
    if (leaving) this.remove(player)
    else player.until = now + GRACE
    if (this.hostId === player.id) {
      const connected = [...this.players.values()].filter((p) => open(p.peer))
      this.hostId = (connected.find((p) => p.ready) ?? connected[0])?.id
      this.hostDeadline = null
      if (this.phase === 'countdown') this.phase = 'lobby'
    }
    this.nextUpdate = 0
  }

  beginCountdown(now) {
    this.hostDeadline = null
    this.phase = 'countdown'
    this.end = now + 3000
    this.nextUpdate = 0
  }

  // A solo host can wait indefinitely. Only rotate while a connected rival
  // is ready, and leave the start decision with the newly selected host.
  rotateHost(ready, now) {
    const index = ready.findIndex((p) => p.id === this.hostId)
    if (!ready.length || (index >= 0 && ready.length === 1)) {
      this.hostDeadline = null
      return
    }
    this.hostDeadline ??= now + HOST_IDLE
    if (now < this.hostDeadline) return
    this.hostId = ready[(index + 1) % ready.length].id
    this.hostDeadline = ready.length > 1 ? now + HOST_IDLE : null
    this.nextUpdate = 0
  }

  advance(now) {
    for (const p of this.players.values()) {
      if (p.until <= now) this.remove(p)
      else if (
        (this.phase === 'lobby' || this.phase === 'results') &&
        open(p.peer) &&
        now - p.lastAction >= LOBBY_IDLE
      ) {
        const peer = p.peer
        peer.send(
          JSON.stringify({ type: 'error', message: 'Du ble koblet fra etter fem minutter uten aktivitet.' }),
        )
        this.detach(p, true, now)
        peer.close(1000)
      }
    }
    if (!this.players.size) return
    const players = [...this.players.values()]
    this.update(now, players)
    if (this.nextUpdate > now) return
    const interval =
      this.phase === 'race'
        ? 1000 / 15
        : this.phase === 'countdown'
          ? 100
          : this.phase === 'results'
            ? 500
            : players.length === 1
              ? 1000
              : 250
    this.nextUpdate = (this.nextUpdate < now - interval ? now : this.nextUpdate) + interval
    const state = {
      type: 'state',
      mode: this.mode,
      phase: this.phase,
      daily: this.isPublic,
      hostId: this.hostId,
      hostRemaining: this.hostDeadline ? Math.ceil((this.hostDeadline - now) / 1000) : undefined,
      round: this.round,
      remaining: this.phase === 'lobby' ? 0 : Math.max(0, (this.end - now) / 1000),
      ...this.snapshot(now, players),
    }
    let frame
    const listening = players.filter((p) => open(p.peer) && p.peer.bufferedAmount < 65536)
    // A small separate packet ahead of the frame keeps the frame itself
    // identical for every peer, so the hosted relay still sends it once.
    for (const p of listening) {
      const note = this.privateMessage?.(p, now)
      if (note) p.peer.send(JSON.stringify(note))
    }
    for (const p of listening) {
      const own = this.privateState?.(p)
      // Share identical updates on the hosted relay, never private inputs.
      p.peer.send(own ? JSON.stringify({ ...state, ...own }) : (frame ??= JSON.stringify(state)))
    }
  }
}
