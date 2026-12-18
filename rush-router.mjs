import { EventEmitter } from 'node:events'
import { randomBytes, randomUUID, createHmac, timingSafeEqual } from 'node:crypto'

// One room host runs the game clock for all active races. Other workers relay
// sockets to it. Only the ownership lease touches storage, never race ticks.
const leaseKey = 'rush-host-v1'
const ttl = 12000

export function rushRouter(vault, subscribe, secret, clock = Date.now) {
  const id = randomUUID()
  const local = new Map(), virtual = new Map()
  let bus, lease, joining, stopped = false
  let queue = [], flush, nextBatch = 0
  let population, snapshot, hasRooms
  // Reject forged resume requests locally before reading storage or
  // subscribing. Only the room can validate the rotating seat itself.
  function signature(room, nonce) {
    return createHmac('sha256', secret).update('rush-seat-v1/' + room + '/' + nonce).digest('base64url')
  }
  function token(room) {
    // The hosted socket has a 300 s lifetime. Leave time for reconnect
    // and clock skew, but never let an old ticket wake a future host.
    const bytes = randomBytes(24)
    bytes.writeUInt32BE(Math.floor(clock() / 1000))
    const nonce = bytes.toString('base64url')
    return nonce + '.' + signature(room, nonce)
  }
  function valid(room, value) {
    if (typeof value !== 'string' || !/^[\w-]{32}\.[\w-]{43}$/.test(value)) return false
    const age = Math.floor(clock() / 1000) - Buffer.from(value.slice(0, 32), 'base64url').readUInt32BE()
    if (age < -5 || age > 320) return false
    return timingSafeEqual(Buffer.from(value.slice(33)), Buffer.from(signature(room, value.slice(0, 32))))
  }

  function send(packet) {
    if (!bus) return
    // An isolated press can go immediately. Keep the same 35 ms spacing
    // between proxy batches under load, including bursts across sockets.
    if (!queue.length) {
      const proxy = lease.owner !== id
      const delay = proxy ? Math.max(0, Math.ceil(nextBatch - performance.now())) : 0
      flush = setTimeout(() => {
        const batch = queue
        queue = []
        if (proxy) nextBatch = performance.now() + 35
        if (batch.length) bus?.publish(batch)
      }, delay).unref()
    }
    // A full state frame is identical for every rider in the room.
    const last = queue.at(-1)
    if (packet.out && last?.out === packet.out) last.to.push(...packet.to)
    else queue.push(packet)
  }
  function reset() {
    const old = bus
    bus = lease = undefined
    clearTimeout(flush)
    nextBatch = 0
    queue = []
    old?.close()
    for (const peer of local.values()) peer.terminate()
    for (const peer of virtual.values()) peer.terminate()
    local.clear()
  }
  function relay(key) {
    const peer = new EventEmitter()
    peer.readyState = 1
    peer.bufferedAmount = 0
    peer.send = out => send({ to: [key], out })
    peer.close = (code = 1012) => {
      if (!virtual.delete(key)) return
      peer.readyState = 3
      send({ close: key, code })
      peer.emit('close')
    }
    peer.terminate = () => peer.close()
    peer.seen = clock()
    virtual.set(key, peer)
    return peer
  }
  function receive(batch, accept) {
    if (!lease || clock() >= lease.until) return
    for (const msg of batch) {
      if (lease.owner === id) {
        if (msg.alive) {
          for (const key of msg.alive) {
            const peer = virtual.get(key)
            if (peer) peer.seen = clock()
          }
        } else if (msg.gone) virtual.get(msg.gone)?.terminate()
        else if (msg.from) {
          let peer = virtual.get(msg.from)
          if (!peer && msg.first) {
            if (virtual.size + local.size >= 240) {
              send({ close: msg.from, code: 1013 })
              continue
            }
            peer = relay(msg.from)
            accept(peer, msg.first, msg.profile)
            continue
          }
          peer?.emit('message', msg.data, false)
        }
      } else if (msg.close) local.get(msg.close)?.close(msg.code)
      else if (msg.out) for (const key of msg.to) {
        const peer = local.get(key)
        if (peer?.readyState === 1 && peer.bufferedAmount < 65536) peer.send(msg.out)
      }
    }
  }

  // Claim with the same conditional-write vault used for profile data. A
  // conflicting writer retries against the winner and adopts its channel.
  async function claim(accept) {
    const selected = await vault.update(leaseKey, old => {
      if (old?.until > clock() && old.owner !== id) return old
      return { owner: id, topic: 'rush-' + randomUUID(), key: randomBytes(32).toString('base64url'), until: clock() + ttl }
    })
    let channel
    channel = await subscribe(selected,
      batch => { if (bus === channel) receive(batch, accept) },
      () => { if (bus === channel) reset() })
    if (stopped || selected.until <= clock()) {
      channel.close()
      throw Error('Lease expired')
    }
    lease = selected
    bus = channel
  }

  let renewing = false
  async function maintain() {
    if (!lease) return
    const now = clock()
    if (now >= lease.until) return reset()
    if (lease.owner !== id) {
      if (!local.size) return reset()
      send({ alive: [...local.keys()] })
    } else {
      for (const peer of virtual.values()) if (now - peer.seen >= 9000) peer.terminate()
      if (!local.size && !virtual.size && !hasRooms()) return
    }
    if (renewing || lease.until - now > ttl / 2) return
    const active = lease
    renewing = true
    try {
      const next = active.owner === id
        ? await vault.update(leaseKey, old => old?.topic === active.topic ? { ...old, counts: population(), until: clock() + ttl } : old)
        : await vault.read(leaseKey)
      if (active !== lease) return
      if (next?.topic !== active.topic) return reset()
      lease = next
    } catch {
      // A temporary failure is safe only until the last confirmed expiry.
    } finally { renewing = false }
  }
  const timer = setInterval(maintain, 2000).unref()
  return {
    token,
    valid,
    // Lobby previews don't open channels. Coalesce all previews on the
    // worker into a single read per interval, including when no room exists.
    async counts(fallback) {
      if (lease?.owner === id) return fallback
      if (lease?.until > clock() && lease.counts) return lease.counts
      if (!snapshot || snapshot.until <= clock()) {
        snapshot = { until: clock() + 10000, read: Promise.resolve(vault.read(leaseKey)).catch(() => null) }
      }
      const row = await snapshot.read
      return row?.until > clock() && row.counts ? row.counts : fallback
    },
    async route(peer, first, profile, accept, counts, occupied) {
      hasRooms = occupied
      population = counts
      if (lease && clock() >= lease.until) reset()
      if (!lease) await (joining ??= claim(accept).finally(() => { joining = null }))
      if (peer.readyState !== 1 || !lease) return peer.terminate()
      const key = randomUUID()
      local.set(key, peer)
      const proxy = lease.owner !== id
      peer.once('close', () => { if (local.delete(key) && proxy) send({ gone: key }) })
      if (!proxy) return accept(peer, first, profile)
      send({ first, from: key, profile })
      peer.on('message', data => send({ from: key, data: data.toString() }))
    },
    stop() {
      stopped = true
      clearInterval(timer)
      reset()
    },
  }
}
