import assert from 'node:assert/strict'
import { test } from 'node:test'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { WebSocket } from 'ws'
import { dailySeed } from '../src/freeride.js'
import { rushIssuer } from '../rush-auth.mjs'
import { attachRush } from '../rooms.mjs'

async function fixture(t, wallTime) {
  let offset = 0
  const server = createServer()
  const issuer = rushIssuer({ update: (_, fn) => fn(null) })
  const stop = attachRush(server, {
    rushKey: issuer.publicKey,
    wallTime,
    now: () => performance.now() + offset,
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    stop()
    server.close()
  })
  const host = '127.0.0.1:' + server.address().port
  const url = 'ws://' + host + '/ws/rush'
  async function join(name, room = 'new', token, resume = false) {
    const peer = new WebSocket(url, { origin: 'http://' + host })
    const send = (msg) => peer.send(JSON.stringify(msg))
    const next = async (match) => {
      const signal = AbortSignal.timeout(6000)
      while (true) {
        const [raw] = await once(peer, 'message', { signal })
        const msg = JSON.parse(raw)
        if (match(msg)) return msg
      }
    }
    await once(peer, 'open')
    send({ type: 'join', room, name, color: '#aabbcc', token, resume })
    let response = await next(() => true)
    if (response.type === 'profile') {
      const ticket = await issuer.issue({ id: name, name }, response.challenge)
      send({ type: 'profile', ticket })
      response = await next(() => true)
    }
    return { ...response, peer, send, state: (match) => next((m) => m.type === 'state' && match(m)) }
  }
  return { url, join, advance: (ms) => (offset += ms) }
}

test('Two real sockets share a clock, race state, results, vote and rematch', async (t) => {
  const { join, advance } = await fixture(t)
  const a = await join('Siri')
  assert.match(a.room, /^[A-Z0-9]{6}$/)
  const b = await join('Bo', a.room)
  const ready = { type: 'ready', ready: true, start: 0 }
  a.send(ready)
  b.send({ ...ready, start: 0.75 })
  await b.state((m) => m.phase === 'countdown')
  advance(3000)
  const race = await a.state((m) => m.phase === 'race')
  assert.equal(race.riders.length, 2)
  assert.equal(race.players[1].start, 0.75)
  assert.equal(race.players[1].color, '#aabbcc')
  assert.ok(!JSON.stringify(race).includes(b.token))
  a.send({ type: 'input', steer: 1, tilt: 0, jump: true, finish: 1, s: 1051 })
  const moving = await b.state((m) => m.riders[0]?.lean > 0)
  assert.equal(moving.riders[0].finish, null)
  assert.ok(moving.riders[0].s < 20)
  advance(121000)
  const [x, y] = await Promise.all([a, b].map((client) => client.state((m) => m.phase === 'results')))
  assert.deepEqual(x.riders, y.riders)
  assert.deepEqual(x.players, y.players)
  assert.ok(x.riders.every((r) => r.dnf || r.finish > 0))
  const best = Math.min(...x.riders.map((r) => r.finish ?? Infinity))
  for (const r of x.riders) {
    const p = x.players.find((p) => p.id === r.id)
    assert.equal(p.wins, Number(r.finish === best))
    assert.equal(p.streak, p.wins)
  }
  assert.equal(x.choices[0], race.seed)
  assert.notEqual(x.choices[1], race.seed)
  b.send({ type: 'vote', seed: x.choices[1] })
  await a.state((m) => m.players.some((p) => p.vote === x.choices[1]))
  advance(15000)
  const rematch = await b.state((m) => m.phase === 'countdown')
  assert.equal(rematch.seed, x.choices[1])
  assert.equal(rematch.round, 2)
  assert.deepEqual(rematch.riders, [])
})

test('Reconnect preserves the rider for five seconds and late joiners only spectate', async (t) => {
  const { join, advance } = await fixture(t)
  const a = await join('Siri', 'public')
  const b = await join('Ola', 'public')
  assert.equal(a.room, b.room)
  a.send({ type: 'start' })
  await a.state((m) => m.phase === 'countdown')
  advance(3000)
  await a.state((m) => m.phase === 'race')
  b.peer.close()
  await a.state((m) => m.players.some((p) => p.id === b.id && !p.connected))
  advance(2000)
  const resumed = await join('Other', a.room, b.token, true)
  assert.equal(resumed.id, b.id)
  const late = await join('Ada', a.room)
  const state = await late.state((m) => m.phase === 'race')
  assert.equal(state.players.find((p) => p.id === late.id).spectator, true)
  assert.deepEqual(
    state.riders.map((r) => r.name),
    ['Siri', 'Ola'],
  )
  resumed.peer.close()
  await a.state((m) => m.players.some((p) => p.id === b.id && !p.connected))
  advance(5100)
  await a.state((m) => m.riders.some((r) => r.id === b.id && r.dnf))
})

test('Public matchmaking, capacity and cross-origin checks keep rooms isolated', async (t) => {
  const { join, url, advance } = await fixture(t)
  const bad = new WebSocket(url, { origin: 'https://other.invalid' })
  const [error] = await once(bad, 'error')
  assert.match(error.message, /403/)
  assert.equal((await join('<Bad>')).type, 'error')
  const a = await join('Siri')
  const b = await join('Liv', 'public')
  assert.notEqual(a.room, b.room)
  const others = await Promise.all(Array.from({ length: 11 }, (_, i) => join('Siri' + i, a.room)))
  assert.ok(others.every((c) => c.room === a.room))
  assert.equal((await join('Tom', a.room)).type, 'error')
  const full = await a.state((m) => m.players.length === 12)
  assert.equal(new Set(full.players.map((p) => p.id)).size, 12)
  for (const p of [a, ...others]) p.send({ type: 'ready', ready: true })
  await a.state((m) => m.phase === 'countdown' && m.players.every((p) => p.ready))
  advance(3000)
  const state = await a.state((m) => m.phase === 'race')
  assert.equal(state.riders.length, 12)
  assert.equal(new Set(state.riders.map((r) => r.x)).size, 12)
  advance(121000)
  const [first, last] = await Promise.all([a, others[10]].map((p) => p.state((m) => m.phase === 'results')))
  assert.deepEqual(first.riders, last.riders)
  assert.ok(first.riders.every((r) => r.dnf || r.finish > 0))
  assert.ok(first.riders.some((r) => r.finish > 0))
})

test('Leaving before the signal cancels countdown. Reclaiming a slot requires its token.', async (t) => {
  const { join } = await fixture(t)
  const a = await join('Siri')
  const b = await join('Ola', a.room)
  for (const p of [a, b]) p.send({ type: 'ready', ready: true })
  await a.state((m) => m.phase === 'countdown')
  b.peer.close()
  await a.state((m) => m.phase === 'lobby')
  const c = await join('Ola', a.room, 'invalid')
  assert.equal(c.type, 'error')
  const lobby = await a.state((m) => m.phase === 'lobby')
  assert.equal(lobby.players.length, 2)
  assert.equal(lobby.players.find((p) => p.id === b.id).connected, false)
})

test('Public heats share the Oslo daily course and change it only between heats', async (t) => {
  let ms = Date.parse('2026-12-17T22:59:59Z')
  const { join, advance } = await fixture(t, () => ms)
  const a = await join('Ada', 'public')
  const b = await join('Liv', 'public')
  a.send({ type: 'start' })
  const lobby = await a.state((m) => m.phase === 'countdown')
  assert.ok(lobby.daily)
  assert.equal(lobby.seed, dailySeed(new Date(ms)))
  ms += 2000
  advance(3100)
  assert.equal((await a.state((m) => m.phase === 'race')).seed, lobby.seed)
  advance(121000)
  const final = await b.state((m) => m.phase === 'results')
  assert.deepEqual(final.choices, [])
  assert.equal(final.seed, lobby.seed)
  advance(15000)
  const next = await b.state((m) => m.round === 2)
  assert.notEqual(next.seed, lobby.seed)
  assert.equal(next.seed, dailySeed(new Date(ms)))
})

test('Public rooms wait for their host, hand off on disconnect and open another heat on demand', async (t) => {
  const { join, advance } = await fixture(t)
  const a = await join('Ada', 'public')
  a.send({ type: 'start' })
  const solo = await a.state(() => true)
  assert.equal(solo.phase, 'lobby')
  assert.equal(solo.hostId, a.id)
  const b = await join('Bo', 'public')
  b.send({ type: 'start' })
  b.send({ type: 'ready', ready: true, start: 0.5 })
  const waiting = await a.state(m => m.players[1]?.start === 0.5)
  assert.equal(waiting.phase, 'lobby')
  assert.ok(waiting.players.every(p => p.ready))
  const c = await join('Liv', 'public')
  assert.equal(c.room, a.room)
  a.send({ type: 'start' })
  await b.state(m => m.phase === 'countdown')
  const d = await join('Ali', 'public')
  assert.notEqual(d.room, a.room)
  a.peer.close()
  assert.equal((await b.state(m => m.hostId === b.id)).phase, 'lobby')
  const back = await join('Ada', a.room, a.token, true)
  assert.equal((await back.state(() => true)).hostId, b.id)
  b.send({ type: 'start' })
  await c.state(m => m.phase === 'countdown')
  advance(3100)
  await c.state(m => m.phase === 'race')
  assert.equal((await join('Eli', 'public')).room, d.room)
})

test('A full public lobby spills into a second waiting room', async (t) => {
  const { join } = await fixture(t)
  const group = await Promise.all(Array.from({ length: 12 }, (_, i) => join('P' + i, 'public')))
  assert.equal(new Set(group.map(p => p.room)).size, 1)
  const next = await join('Next', 'public')
  assert.notEqual(next.room, group[0].room)
  assert.equal((await next.state(() => true)).hostId, next.id)
})

test('Activity reports only connected racers, excludes stats sockets and separates spectators', async t => {
  const { join, advance, url } = await fixture(t)
  const stats = async () => {
    const peer = new WebSocket(url)
    await once(peer, 'open')
    peer.send(JSON.stringify({ type: 'stats' }))
    const [raw] = await once(peer, 'message')
    return JSON.parse(raw)
  }
  const a = await join('Liv', 'public')
  const b = await join('Bo', 'public')
  assert.deepEqual(await stats(), { type: 'stats', online: 2, racing: 0, today: 0, week: 0 })
  a.send({ type: 'start' })
  await b.state(m => m.phase === 'countdown')
  advance(3100)
  await b.state(m => m.phase === 'race')
  const spectator = await join('Ada', a.room)
  assert.deepEqual(await stats(), { type: 'stats', online: 3, racing: 2, today: 2, week: 2 })
  b.peer.close()
  await spectator.state(m => m.players.some(p => !p.connected))
  assert.deepEqual(await stats(), { type: 'stats', online: 2, racing: 1, today: 2, week: 2 })
})
