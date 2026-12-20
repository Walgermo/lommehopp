// Authoritative points race. Competitors share a clock and a course, but
// each gets a fresh village: an early hit cannot steal another player's score.
import { Room, open } from '../multiplayer/room.js'
import { createRun, step, HZ, MAX_TICKS } from './physics.js'

const colors = ['#fa5141', '#1287d9', '#09bc88', '#a870f2']
const buffer = 24 // 200 ms for client prediction and the optional relay hop.
const compact = (v) => Math.round(v * 1000) / 1000

function objective(run, leg) {
  return leg === 1 ? run.bestCombo : leg === 2 ? run.precision : run.score
}

function rider({ id, name, color, run, dnf, cupPoints }, leg, results) {
  const { tick, score, hits, bestCombo, tumbling, done } = run
  return {
    id,
    name,
    color,
    tick,
    score,
    hits,
    bestCombo,
    tumbling,
    done,
    dnf,
    ...(leg && { objective: objective(run, leg), cupPoints }),
    ...(leg === 2 && results && { marks: run.precisionMarks }),
    x: compact(run.x),
    y: compact(run.y),
    s: compact(run.s),
    v: compact(run.v),
    vx: compact(run.vx),
    vy: compact(run.vy),
    pitch: compact(run.pitch),
    yaw: compact(run.yaw),
    spin: compact(run.spin),
    lean: compact(run.lean),
    roll: compact(run.roll),
    air: compact(run.air),
    shock: compact(run.shock),
  }
}

export class KrasjRoom extends Room {
  constructor(key, isPublic) {
    super(key, isPublic, 'krasj', colors.length)
    this.hosted = true
    this.entries = new Map()
    this.tick = 0
    this.leg = 0 // Classic, or 1–3 for a private cup.
  }

  newSeat() {
    const used = new Set([...this.players.values()].map((p) => p.color))
    return { ready: !this.leg, cupPoints: 0, color: colors.find((c) => !used.has(c)) }
  }

  get betweenLegs() {
    return this.leg > 0 && (this.phase === 'results' ? this.leg < 3 : this.leg > 1)
  }

  resetSeries(cup) {
    if (this.phase === 'results') this.round++
    this.phase = 'lobby'
    this.hostDeadline = null
    this.tick = this.nextUpdate = 0
    this.entries.clear()
    this.leg = cup ? 1 : 0
    for (const player of this.players.values()) {
      player.cupPoints = 0
      player.ready = player.id === this.hostId
    }
  }

  join(peer, data, now, profile, token) {
    if (!data.resume && (this.phase === 'race' || this.phase === 'countdown'))
      return 'Dette løpet er allerede i gang. Prøv igjen etter målgang.'
    // Do not backfill a live cup. A sole remaining host can invite a
    // replacement to restart from leg one following a forfeit.
    const restart = this.betweenLegs && this.players.size < 2
    if (!data.resume && this.betweenLegs && !restart) return 'Cupen er i gang. Prøv igjen etter finalen.'
    const seat = super.join(peer, data, now, profile, token)
    if (typeof seat !== 'string' && !data.resume && (this.phase === 'results' || restart)) {
      if (this.leg) {
        this.resetSeries(true)
        return seat
      }
      // An invited replacement did not compete in the previous round.
      // Move the group to the next lobby rather than ranking them last.
      this.phase = 'lobby'
      this.hostDeadline = null
      this.tick = 0
      this.entries.clear()
      this.round++
    }
    return seat
  }

  canMatch() {
    return [...this.players.values()].every((p) => open(p.peer) && (p.ready || p.id === this.hostId))
  }

  detach(player, leaving, now) {
    super.detach(player, leaving, now)
    if (this.phase === 'countdown') this.phase = 'lobby'
    const entry = this.entries.get(player.id)
    if (entry && this.phase === 'race') {
      entry.pending.length = 0
      entry.mask = 0
    }
  }

  remove(player) {
    this.players.delete(player.id)
    const entry = this.entries.get(player.id)
    if (entry && !entry.run.done) entry.dnf = true
    this.nextUpdate = 0
  }

  receive(player, msg, now) {
    if (msg.type === 'cup') {
      if (
        this.isPublic ||
        player.id !== this.hostId ||
        typeof msg.enabled !== 'boolean' ||
        (this.phase !== 'lobby' && this.phase !== 'results') ||
        (this.betweenLegs && this.players.size >= 2) ||
        msg.enabled === Boolean(this.leg)
      )
        return
      player.lastAction = now
      this.resetSeries(msg.enabled)
      return
    }
    if (msg.type === 'input') {
      if (msg.round !== this.round || (this.phase !== 'countdown' && this.phase !== 'race')) return
      const entry = this.entries.get(player.id)
      if (!entry || entry.run.done) return
      // First packet can arrive while the countdown is still visible.
      // Never edit committed ticks or let a client preprogram the descent.
      const limit = this.phase === 'countdown' ? 0 : this.tick + 2 * buffer
      if (msg.tick > limit) return
      // Preserve even a short jump or kick when several delayed edges
      // arrive together. Once committed, an edge cannot be backdated.
      const last = entry.pending.at(-1)
      if ((last?.[1] ?? entry.mask) === msg.mask) return
      const at = Math.max(this.tick, msg.tick, last ? last[0] + 1 : 0)
      if (at <= this.tick + 2 * buffer) entry.pending.push([at, msg.mask])
      return
    }
    if (msg.type === 'ready' && this.phase !== 'race') {
      player.ready = msg.ready
      player.lastAction = now
      if (!player.ready && this.phase === 'countdown') this.phase = 'lobby'
      this.nextUpdate = 0
    }
    if (
      msg.type !== 'start' ||
      player.id !== this.hostId ||
      (this.phase !== 'lobby' && this.phase !== 'results')
    )
      return
    if (this.players.size < 2 || !this.canMatch()) return
    const players = [...this.players.values()]
    player.ready = true
    player.lastAction = now
    if (this.phase === 'results') {
      this.round++
      if (this.leg) {
        this.leg = (this.leg % 3) + 1
        if (this.leg === 1) for (const p of players) p.cupPoints = 0
      }
    }
    this.tick = 0
    this.entries.clear()
    for (const { id, name, color, cupPoints } of players) {
      this.entries.set(id, {
        id,
        name,
        color,
        cupPoints,
        run: createRun(),
        mask: 0,
        pending: [],
        inputs: [],
        dnf: false,
      })
    }
    this.beginCountdown(now)
  }

  finish(now) {
    this.phase = 'results'
    this.end = now
    this.nextUpdate = 0
    const entries = [...this.entries.values()]
    const result = (e) => (this.leg ? e.cupPoints : e.run.score)
    let best = -1
    for (const entry of entries) {
      if (!entry.run.done) entry.dnf = true
      if (entry.dnf) continue
      // The three events use different units. Give one cup point per
      // rival beaten in each leg, with equal points for a shared place.
      if (this.leg) {
        const mark = objective(entry.run, this.leg)
        for (const other of entries)
          if (!other.run.done || other.dnf || objective(other.run, this.leg) < mark) entry.cupPoints++
      }
      best = Math.max(best, result(entry))
    }
    for (const player of this.players.values()) {
      const entry = this.entries.get(player.id)
      if (entry && !entry.dnf) {
        player.cupPoints = entry.cupPoints
        if ((!this.leg || this.leg === 3) && result(entry) === best) player.wins++
      }
      player.ready = false
      player.lastAction = now
    }
  }

  update(now, players) {
    if (this.phase === 'lobby' || this.phase === 'results') {
      if (this.isPublic)
        this.rotateHost(
          players.filter((p) => open(p.peer) && (p.ready || p.id === this.hostId)),
          now,
        )
      return
    }
    if (this.phase === 'countdown' && now >= this.end) {
      this.start = this.end
      this.end = this.start + ((MAX_TICKS + buffer) * 1000) / HZ
      this.phase = 'race'
      this.nextUpdate = 0
    }
    if (this.phase !== 'race') return
    const target = Math.min(Math.floor(((now - this.start) * HZ) / 1000) - buffer, this.tick + HZ, MAX_TICKS)
    while (this.tick < target) {
      let finished = true
      for (const e of this.entries.values()) {
        if (e.dnf || e.run.done) continue
        if (e.pending[0]?.[0] === this.tick) e.mask = e.pending.shift()[1]
        if (e.run.lastMask !== e.mask) e.inputs.push([this.tick, e.mask])
        step(e.run, e.mask)
        if (!e.run.done) finished = false
      }
      this.tick++
      if (finished || this.tick === MAX_TICKS) {
        this.finish(now)
        break
      }
    }
  }

  snapshot(now, players) {
    const racing = this.phase === 'race'
    const results = this.phase === 'results'
    return {
      leg: this.leg,
      players: players.map(({ id, name, color, ready, peer, wins, cupPoints }) => ({
        id,
        name,
        color,
        ready,
        connected: open(peer),
        wins,
        ...(this.leg && { cupPoints }),
      })),
      riders: racing || results ? [...this.entries.values()].map((e) => rider(e, this.leg, results)) : [],
      tick: this.tick,
      time: racing ? (now - this.start) / 1000 : this.tick / HZ,
    }
  }

  // Only the rider needs its input history to reconcile prediction,
  // rebuild after reconnect and reproduce the score in a local replay.
  privateState(player) {
    const entry = this.entries.get(player.id)
    return { inputs: entry?.inputs ?? [] }
  }
}
