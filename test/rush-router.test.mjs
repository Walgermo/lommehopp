import assert from 'node:assert/strict'
import test from 'node:test'
import { once, on } from 'node:events'
import { WebSocket } from 'ws'
import { rushIssuer } from '../rush-auth.mjs'
import { createRushHost } from '../rush-server.mjs'
import { rushRouter } from '../rush-router.mjs'
import { rushChannel } from '../rush-channel.mjs'

function memoryChannel() {
  const receivers = new Map()
  return async (lease, receive) => {
    receivers.set(receive, lease.topic)
    return {
      publish(batch) {
        for (const [listener, topic] of receivers)
          if (listener !== receive && topic === lease.topic)
            queueMicrotask(() => listener(structuredClone(batch)))
      },
      close() { receivers.delete(receive) },
    }
  }
}

async function fixture(t) {
  const url = process.env.RUSH_TEST_REALTIME_URL
  const transport = url ? rushChannel(url, process.env.RUSH_TEST_REALTIME_KEY) : memoryChannel()
  const store = new Map()
  const reads = []
  const vault = {
    read(key) {
      reads.push(key)
      return store.get(key)
    },
    update(key, fn) {
      const row = fn(store.get(key))
      store.set(key, row)
      return row
    },
  }
  const issuer = rushIssuer(vault)
  const origin = 'https://game.example'
  const key = await issuer.publicKey()
  const servers = await Promise.all([1, 2].map(async () => {
    const host = createRushHost(origin, '/ws/rush', key, vault, rushRouter(vault, transport, 'test-token-key'))
    t.after(host.shutdown)
    host.server.listen(0, '127.0.0.1')
    await once(host.server, 'listening')
    return 'ws://127.0.0.1:' + host.server.address().port + '/ws/rush'
  }))
  async function join(worker, name, room = 'public', token, mode = 'rush') {
    const peer = new WebSocket(servers[worker], { origin })
    await once(peer, 'open')
    const packets = on(peer, 'message', { signal: AbortSignal.timeout(35000), close: ['close'] })
    async function next(match = () => true) {
      for (;;) {
        const { value } = await packets.next()
        assert.ok(value, 'connection closed while waiting for a packet')
        const m = JSON.parse(value[0])
        if (match(m)) return m
      }
    }
    const send = data => peer.send(JSON.stringify(data))
    const join = mode === 'krasj' ? { type: 'join-krasj', mode, sameResults: true } : { type: 'join' }
    send(name ? { ...join, room, token, resume: !!token } : { type: 'stats' })
    let reply = await next()
    if (reply.type === 'profile') {
      send({ type: 'profile', ticket: name === 'invalid' ? 'bad' : await issuer.issue({ id: name, name }, reply.challenge) })
      reply = await next()
    }
    return { peer, next, send, ...reply }
  }
  return { join, store, reads }
}

test('Independent servers share an atomic public queue, race clock and reconnect seats', { timeout: 25000 }, async t => {
  const { join, store } = await fixture(t)
  const stats = await join(1)
  assert.equal(stats.online, 0)
  assert.ok(!store.has('rush-host-v1'))
  const [alice, bob] = await Promise.all([join(0, 'Alice'), join(1, 'Bob')])
  assert.equal(alice.type, 'welcome')
  assert.equal(bob.type, 'welcome')
  assert.equal(alice.room, bob.room)
  assert.equal((await join(0)).online, 2)
  const lobby = await alice.next(m => m.type === 'state' && m.players.length === 2)
  const host = alice.id === lobby.hostId ? alice : bob
  host.send({ type: 'start' })
  const [a, b] = await Promise.all([alice, bob].map(p => p.next(m => m.phase === 'race')))
  assert.equal(a.seed, b.seed)
  assert.deepEqual(a.riders, b.riders)
  bob.peer.close()
  await alice.next(m => m.phase === 'race' && m.players.some(p => !p.connected))
  const resumed = await join(0, 'Bob', alice.room, bob.token)
  assert.equal(resumed.id, bob.id)
  assert.notEqual(resumed.token, bob.token)
  resumed.send({ type: 'input', steer: 1, tilt: 0, jump: false })
  await alice.next(m => m.riders?.some(r => r.id === bob.id && r.lean > 0))
})

test('A private invite from a different worker still requires a valid signed profile', { timeout: 20000 }, async t => {
  const { join } = await fixture(t)
  const a = await join(0, 'Per', 'new')
  assert.equal((await join(1, 'Per', a.room)).type, 'error')
  assert.equal((await join(1, 'Liv', a.room, 'bad')).type, 'error')
  const b = await join(1, 'Liv', a.room)
  assert.equal(b.type, 'welcome')
  assert.equal(b.room, a.room)
  const state = await b.next(m => m.type === 'state')
  assert.deepEqual(state.players.map(p => p.name), ['Per', 'Liv'])
  assert.ok(!JSON.stringify(state).includes(a.token))
  assert.equal((await join(1, 'Ada', 'ABC000')).type, 'missing')
})

test('The remote racer can take over an idle host across lease renewals', {
  skip: !process.env.RUSH_TEST_REALTIME_URL, timeout: 40000,
}, async t => {
  const { join, store } = await fixture(t)
  const a = await join(0, 'Alva')
  const owner = store.get('rush-host-v1')
  const b = await join(1, 'Ben')
  await b.next(m => m.type === 'state' && m.hostId === b.id)
  assert.equal(owner.owner, store.get('rush-host-v1').owner)
  assert.ok(owner.until < store.get('rush-host-v1').until)
  b.send({ type: 'start' })
  await a.next(m => m.phase === 'countdown')
})

test('Invalid joins never claim a host and lobby previews share reads', async t => {
  const { join, store, reads } = await fixture(t)
  assert.equal((await join(0, 'invalid')).type, 'error')
  assert.equal((await join(0, 'Racer', 'ABC123', 'x'.repeat(32) + '.' + 'y'.repeat(43))).type, 'error')
  assert.deepEqual(reads, [])
  const previews = await Promise.all(Array.from({ length: 10 }, () => join(0)))
  assert.ok(previews.every(p => p.online === 0))
  assert.deepEqual(reads, ['rush-host-v1', 'rush-participants-v1'])
  assert.ok(!store.has('rush-host-v1'))
})

test('A signed seat can survive the full hosted socket lifetime but cannot wake a future room', t => {
  let time = Date.now()
  const router = rushRouter(null, null, 'test-secret', () => time)
  t.after(router.stop)
  const token = router.token('ABC123')
  assert.ok(!router.valid('DEF456', token))
  time += 315000
  assert.ok(router.valid('ABC123', token))
  time += 6000
  assert.ok(!router.valid('ABC123', token))
})

test('Krasj invites and reconnects cross workers while Fjordrush stays separate', { timeout: 25000 }, async t => {
  const { join } = await fixture(t)
  const party = (worker, name, room, token) => join(worker, name, room, token, 'krasj')
  // Establish ownership on the other worker before the Krasj host joins.
  const race = await join(0, 'Alva', 'new')
  const host = await party(1, 'Inga', 'new')
  assert.equal(host.type, 'welcome')
  assert.equal(host.mode, 'krasj')
  assert.notEqual(host.room, race.room)
  assert.notEqual((await join(1, 'Pia', host.room)).type, 'welcome')
  assert.notEqual((await party(1, 'Pia', race.room)).type, 'welcome')
  const friend = await party(0, 'Eirik', host.room)
  assert.equal(friend.room, host.room)
  const lobby = await host.next(m => m.phase === 'lobby' && m.players.length === 2)
  assert.equal(lobby.hostId, host.id)
  host.send({ type: 'start' })
  const [first, second] = await Promise.all([host, friend].map(p => p.next(m => m.phase === 'race')))
  assert.equal(first.round, second.round)
  assert.deepEqual(first.riders.map(r => r.id), second.riders.map(r => r.id))
  assert.ok(!JSON.stringify(first).includes(friend.token))
  friend.peer.close()
  await host.next(m => m.phase === 'race' && m.players.some(p => !p.connected))
  const resumed = await party(1, 'Eirik', host.room, friend.token)
  assert.equal(resumed.id, friend.id)
  assert.notEqual(resumed.token, friend.token)
  const snap = await resumed.next(m => m.phase === 'race' && m.tick > 0)
  assert.equal(snap.round, first.round)
  assert.ok(snap.players.every(p => p.connected))
  assert.equal((await race.next(m => m.type === 'state')).players.length, 1)
})
