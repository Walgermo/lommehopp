import assert from 'node:assert/strict'
import { once, on } from 'node:events'
import { createServer } from 'node:http'
import test from 'node:test'
import { WebSocket } from 'ws'
import { rushIssuer } from '../rush-auth.mjs'
import { attachRush } from '../rooms.mjs'
import { watchRun } from '../src/krasj/run.js'
import { KrasjRoom } from '../src/krasj/room.js'

async function fixture(t) {
  let now = 100
  const server = createServer()
  const issuer = rushIssuer({ update: (_, fn) => fn(null) })
  const stop = attachRush(server, { rushKey: issuer.publicKey, now: () => now })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    stop()
    server.close()
  })
  const url = 'ws://127.0.0.1:' + server.address().port + '/ws/rush'
  async function join(name, room = 'new', token, type = 'join-krasj', sameResults) {
    const peer = new WebSocket(url)
    await once(peer, 'open')
    const messages = on(peer, 'message', { signal: AbortSignal.timeout(15000), close: ['close'] })
    const send = (msg) => peer.send(JSON.stringify(msg))
    async function next(match = () => true) {
      for (;;) {
        const { value } = await messages.next()
        assert.ok(value, 'socket closed before expected packet')
        const msg = JSON.parse(value[0])
        if (match(msg)) return msg
      }
    }
    send({ type, room, token, resume: !!token, sameResults })
    let reply = await next()
    if (reply.type === 'profile') {
      send({ type: 'profile', ticket: await issuer.issue({ id: name, name }, reply.challenge) })
      reply = await next()
    }
    async function flush() {
      // Advance the fake clock only after the server read our inputs.
      peer.ping()
      await once(peer, 'pong')
    }
    return { ...reply, peer, send, next, flush }
  }
  return {
    join,
    advance: (ms) => {
      now += ms
    },
  }
}

const input = (tick, mask, round = 1) => ({ type: 'input', round, tick, mask })
const start = { type: 'start' }
const ready = { type: 'ready', ready: true }
const race = (m) => m.phase === 'race'
const result = (m) => m.phase === 'results'
const countdown = (m) => m.phase === 'countdown'

test('Four simultaneous runs reproduce solo physics and private replays. The next heat starts clean.', async (t) => {
  const { join, advance } = await fixture(t)
  const a = await join('Ada')
  a.send(start)
  await a.flush()
  const b = await join('Bo', a.room)
  const c = await join('Cam', a.room)
  const d = await join('Dan', a.room)
  const group = [a, b, c, d]
  const lobby = await d.next((m) => m.phase === 'lobby' && m.players.length === 4)
  assert.equal(lobby.hostId, a.id)
  assert.equal(new Set(lobby.players.map((p) => p.color)).size, 4)
  assert.equal((await join('Eve', a.room)).type, 'error')
  assert.equal((await join('Eve', a.room, undefined, 'join')).type, 'missing')
  assert.equal((await join('Bo')).type, 'error')
  assert.equal((await join(null, undefined, undefined, 'stats')).online, 0)
  b.send(start)
  b.send({ type: 'ready', ready: false })
  await a.next((m) => m.phase === 'lobby' && m.players.some((p) => p.id === b.id && !p.ready))
  a.send(start)
  await a.flush()
  b.send(ready)
  await a.next((m) => m.phase === 'lobby' && m.players.every((p) => p.ready))
  a.send(start)
  await Promise.all(group.map((p) => p.next(countdown)))
  advance(3000)
  await Promise.all(group.map((p) => p.next(race)))
  // Same line and same intact targets for A and D. Claims of points,
  // identity, invalid rounds and distant future inputs have no authority.
  const masks = [5, 9, 0, 5]
  for (const [i, p] of group.entries()) {
    p.send({ ...input(0, masks[i]), score: 9999999, id: b.id, done: true })
    p.send(input(1, 17, 2))
    p.send(input(999, 2))
  }
  await Promise.all(group.map((p) => p.flush()))
  advance(350)
  await Promise.all(group.map((p) => p.next((m) => race(m) && m.tick > 0)))
  advance(40000)
  const states = await Promise.all(group.map((p) => p.next(result)))
  const best = Math.max(...states[0].riders.map((r) => r.score))
  for (const [i, frame] of states.entries()) {
    assert.deepEqual(frame.riders, states[0].riders)
    assert.deepEqual(frame.players, states[0].players)
    assert.deepEqual(frame.inputs, masks[i] ? [[0, masks[i]]] : [])
    assert.ok(!group.some((p) => JSON.stringify(frame).includes(p.token)))
    const r = frame.riders[i]
    const replay = watchRun(frame.inputs)
    assert.equal(r.done, true)
    assert.equal(r.score, replay.score)
    assert.equal(r.hits, replay.hits)
    assert.equal(r.bestCombo, replay.bestCombo)
    assert.equal(r.tick, replay.tick)
    assert.equal(frame.players[i].wins, Number(r.score === best))
  }
  assert.equal(states[0].riders[0].score, states[0].riders[3].score)
  assert.ok(new Set(states[0].riders.map((r) => r.score)).size > 1)
  a.send(start)
  await a.flush()
  for (const p of [b, c, d]) p.send(ready)
  await a.next((m) => result(m) && m.players.slice(1).every((p) => p.ready))
  a.send(start)
  const reset = await a.next(countdown)
  assert.equal(reset.round, 2)
  assert.deepEqual(reset.riders, [])
  assert.deepEqual(reset.inputs, [])
  a.send(input(0, 9, 1))
  await a.flush()
  advance(3400)
  const second = await a.next((m) => race(m) && m.round === 2)
  assert.equal(second.riders.length, 4)
  assert.deepEqual(second.inputs, [])
  assert.ok(second.riders.every((r) => r.score === 0))
})

test('Krasj public queue excludes Rush and unavailable groups, with countdown cancellation and host handoff', async (t) => {
  const { join } = await fixture(t)
  const a = await join('Ada', 'public')
  const b = await join('Bo', 'public')
  assert.equal(a.room, b.room)
  a.send({ type: 'cup', enabled: true })
  const rush = await join('Carl', 'public', undefined, 'join')
  assert.notEqual(rush.room, a.room)
  a.send(start)
  assert.equal((await b.next(countdown)).leg, 0)
  assert.equal((await join('Eve', a.room)).type, 'error')
  a.peer.close()
  await b.next((m) => m.phase === 'lobby' && m.hostId === b.id && !m.players[0].connected)
  assert.notEqual((await join('Dan', 'public')).room, a.room)
  const back = await join('Ada', a.room, a.token)
  assert.equal(back.id, a.id)
  assert.notEqual(back.token, a.token)
  assert.equal((await join('Ada', a.room, a.token)).type, 'error')
  b.send(start)
  await back.next(countdown)
  back.send({ type: 'leave' })
  await b.next((m) => m.phase === 'lobby' && m.players.length === 1)
  assert.equal((await join('Ada', a.room, back.token)).type, 'error')
})

test('A dropped rider can reconstruct the run. Expired seats forfeit and ties share the win.', async (t) => {
  const { join, advance } = await fixture(t)
  const a = await join('Ada')
  const b = await join('Bo', a.room)
  const c = await join('Cam', a.room)
  a.send(start)
  await c.next(countdown)
  advance(3000)
  await c.next(race)
  c.send(input(0, 1))
  await c.flush()
  advance(400)
  await c.next((m) => m.inputs?.length > 0)
  c.peer.close()
  await a.next((m) => race(m) && !m.players[2].connected)
  advance(200)
  const back = await join('Cam', a.room, c.token)
  const state = await back.next(race)
  assert.deepEqual(state.inputs, [
    [0, 1],
    [24, 0],
  ])
  back.peer.close()
  await a.next((m) => race(m) && !m.players[2].connected && m.tick > 24)
  advance(21000)
  const final = await b.next(result)
  assert.equal(final.riders[2].dnf, true)
  assert.deepEqual(
    final.players.map((p) => p.wins),
    [1, 1],
  )
  assert.equal((await join('Cam', a.room, back.token)).type, 'error')
  const replacement = await join('Eli', a.room)
  const lobby = await replacement.next((m) => m.phase === 'lobby')
  assert.equal(lobby.round, 2)
  assert.deepEqual(lobby.riders, [])
})

test('A delayed jump and release retain their edges without rewriting a committed tick', () => {
  const room = new KrasjRoom('ABCDEF', false)
  const join = (name) => room.join({ readyState: 1, send() {}, bufferedAmount: 0 }, {}, 1, { name, id: name })
  const a = join('Ada')
  join('Bo')
  room.receive(a, start, 1)
  room.advance(3401)
  assert.equal(room.tick, 24)
  room.receive(a, input(0, 16), 3401)
  room.receive(a, input(1, 0), 3401)
  room.advance(3501)
  assert.deepEqual(room.privateState(a).inputs, [
    [24, 16],
    [25, 0],
  ])
})

test('The guard refuses malformed controls before entering the simulation', async (t) => {
  const { join } = await fixture(t)
  for (const [id, packet] of [
    input(-1, 1),
    input(1, 32),
    input(0, 2.5),
    input(3, 1, 0),
    { type: 'score', score: 9000 },
    { type: 'cup', enabled: 'yes' },
  ].entries()) {
    const p = await join('Test' + id)
    p.send(packet)
    assert.equal((await once(p.peer, 'close'))[0], 1008)
  }
})

test('Private cup scores three different replay-derived objectives, then starts a fresh rematch', async (t) => {
  const { join, advance } = await fixture(t)
  const host = await join('Ada')
  const players = [host, await join('Bo', host.room), await join('Cam', host.room)]
  const select = { type: 'cup', enabled: true, leg: 3, cupPoints: 1000 }
  players[1].send(select)
  await players[1].flush()
  const classic = await host.next((m) => m.players.length === 3)
  assert.equal(classic.leg, 0)
  host.send(select)
  const selected = await host.next((m) => m.leg === 1)
  assert.ok(selected.players.slice(1).every((p) => !p.ready))
  const totals = [0, 0, 0]
  for (const leg of [1, 2, 3, 1]) {
    for (const p of players.slice(1)) p.send(ready)
    await host.next((m) => m.players.every((p) => p.ready || p.id === host.id))
    host.send(start)
    const frame = await host.next(countdown)
    assert.equal(frame.leg, leg)
    assert.deepEqual(
      frame.players.map((p) => p.cupPoints),
      leg === 1 ? [0, 0, 0] : totals,
    )
    if (frame.round === 4) {
      assert.deepEqual(
        frame.players.map((p) => p.wins),
        [1, 1, 1],
      )
      break
    }
    // Tucking wins for raw damage but loses both the chain and the
    // precision contest to braking. A third-leg comeback ties the cup.
    host.send(input(0, 1, frame.round))
    for (const p of players.slice(1)) p.send(input(0, 2, frame.round))
    await Promise.all(players.map((p) => p.flush()))
    advance(3000)
    await host.next(race)
    host.send({ type: 'cup', enabled: false })
    await host.flush()
    advance(40000)
    const frames = await Promise.all(players.map((p) => p.next((m) => result(m) && m.round === frame.round)))
    const riders = frames[0].riders
    for (const [i, r] of riders.entries()) {
      const replay = watchRun(frames[i].inputs)
      assert.equal(frames[i].leg, leg)
      assert.deepEqual(frames[i].riders, riders)
      assert.equal(r.score, replay.score)
      assert.equal(r.objective, replay[['', 'bestCombo', 'precision', 'score'][leg]])
      if (leg === 2) assert.deepEqual(r.marks, replay.precisionMarks)
      else assert.equal(r.marks, undefined)
      totals[i] += riders.filter((other) => other.objective < r.objective).length
      assert.equal(r.cupPoints, totals[i])
    }
    assert.deepEqual(totals, leg === 3 ? [2, 2, 2] : [0, leg, leg])
    assert.deepEqual(
      frames[0].players.map((p) => p.wins),
      leg === 3 ? [1, 1, 1] : [0, 0, 0],
    )
    if (leg === 1) {
      assert.equal((await join('Eve', host.room)).type, 'error')
      host.send({ type: 'cup', enabled: false })
      await host.flush()
    }
  }
})

test('A cup survives a cancelled countdown and resets after the last rival leaves', () => {
  const room = new KrasjRoom('ABCDEF', false)
  const join = (name) => room.join({ readyState: 1, send() {}, bufferedAmount: 0 }, {}, 1, { name, id: name })
  const host = join('Ada')
  room.receive(host, { type: 'cup', enabled: true }, 1)
  const guest = join('Bo')
  room.receive(guest, ready, 1)
  room.receive(host, start, 1)
  for (let ms = 3001; room.phase !== 'results' && ms < 43001; ms += 1000) room.advance(ms)
  assert.equal(room.phase, 'results')
  room.receive(guest, ready, 44001)
  room.receive(host, start, 44001)
  room.receive(guest, { type: 'ready', ready: false }, 44002)
  assert.equal(room.phase, 'lobby')
  assert.equal(room.leg, 2)
  assert.equal(typeof join('Cam'), 'string')
  room.detach(guest, true, 44003)
  assert.equal(typeof join('Dan'), 'object')
  assert.equal(room.leg, 1)
  assert.equal(host.cupPoints, 0)
  room.receive(host, { type: 'cup', enabled: false }, 44004)
  assert.equal(room.leg, 0)
})

test('Only opted-in sockets get short podium repeats, never on a change or resume', async (t) => {
  const { join, advance } = await fixture(t)
  const host = await join('Ada')
  const guest = await join('Bo', host.room, undefined, 'join-krasj', true)
  host.send(start)
  await host.next(countdown)
  advance(3000)
  await guest.next(race)
  advance(40000)
  const first = await guest.next(result)
  const legacy = await host.next(result)
  advance(500)
  assert.deepEqual(await guest.next(), { type: 'same' })
  assert.deepEqual(await host.next(), legacy)
  guest.send(ready)
  const changed = await guest.next()
  assert.equal(changed.phase, 'results')
  assert.notDeepEqual(changed.players, first.players)
  guest.peer.terminate()
  const resumed = await join('Bo', host.room, guest.token, 'join-krasj', true)
  assert.deepEqual(await resumed.next(), changed)
})
