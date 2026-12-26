import assert from 'node:assert/strict'
import { EventEmitter, once } from 'node:events'
import { createServer } from 'node:http'
import { test } from 'node:test'
import { WebSocket } from 'ws'
import { attachRush } from '../rooms.mjs'
import { rushGuard } from '../rush-guard.mjs'
import { rushRouter } from '../rush-router.mjs'

const request = (remoteAddress, ip) => ({
  socket: { remoteAddress }, headers: { 'x-vercel-forwarded-for': ip, 'x-forwarded-for': ip },
})
const join = { type: 'join', room: 'public', start: 0 }
const input = { type: 'input', steer: 1, tilt: 0, jump: true }

function session(guard) {
  const entry = guard.allow(request('127.0.0.1'))
  const sent = []
  const socket = Object.assign(new EventEmitter(), {
    readyState: 1, bufferedAmount: 0,
    close(code) { this.code = code; this.readyState = 3; this.emit('close') },
    terminate() { this.close(1006) },
    pause() {}, resume() {}, send(raw) { sent.push(JSON.parse(raw)) },
  })
  const seen = []
  const peer = guard.attach(socket, entry)
  peer.on('message', raw => seen.push(JSON.parse(raw)))
  return { peer, sent, seen, socket, send: msg => socket.emit('message', JSON.stringify(msg), false) }
}

test('Only Vercel uses a single trusted forwarded IP, grouping IPv6 privacy addresses', () => {
  const local = rushGuard(() => 0, false), hosted = rushGuard(() => 0, true)
  const a = request('127.0.0.1', '192.0.2.1'), b = request('127.0.0.1', '192.0.2.2')
  assert.equal(local.allow(a), local.allow(b))
  assert.equal(local.allow(a), local.allow(request('::ffff:127.0.0.1')))
  assert.notEqual(hosted.allow(a), hosted.allow(b))
  const client = ip => hosted.allow(request('127.0.0.1', ip))
  assert.equal(client('192.0.2.1, 192.0.2.2'), client(undefined))
  assert.equal(client('2001:db8::1'), client('2001:0db8:0:0:ffff:ffff:ffff:ffff'))
  assert.notEqual(client('2001:db8::1'), client('2001:db8:1::1'))
})

test('Upgrade budgets refill per address and per worker, then discard idle entries', () => {
  let time = 0
  const guard = rushGuard(() => time, false)
  const a = request('192.0.2.1')
  for (let i = 0; i < 96; i++) assert.ok(guard.allow(a))
  assert.equal(guard.allow(a), undefined)
  for (let i = 0; i < 144; i++) assert.ok(guard.allow(request('198.51.100.' + i)))
  assert.equal(guard.allow(request('203.0.113.1')), undefined)
  time += 500
  const entry = guard.allow(a)
  assert.ok(entry)
  assert.equal(guard.allow(a), undefined)
  time += 60000
  guard.sweep()
  assert.notEqual(guard.allow(a), entry)
})

test('Stats and new join budgets are independent and leave room for reconnects', () => {
  const guard = rushGuard(() => 0)
  function accepted(message) {
    const { send, socket, seen } = session(guard)
    send(message)
    if (seen.length) socket.close(1000)
    return seen.length > 0
  }
  for (let i = 0; i < 24; i++) assert.ok(accepted({ type: 'stats' }))
  assert.ok(!accepted({ type: 'stats' }))
  for (let i = 0; i < 30; i++) assert.ok(accepted(join))
  assert.ok(!accepted(join))
  assert.ok(accepted({ type: 'join', resume: true, room: 'ABC123', token: 'checked-by-router' }))
})

test('Only player intent survives the guard, malformed or excess packets stop before the relay', () => {
  const guard = rushGuard(() => 0)
  const { send, socket, seen } = session(guard)
  send({ ...join, name: 'Forged', profile: 'fake', equipment: {} })
  send({ type: 'profile', ticket: 'signed', id: 123 })
  send({ ...input, id: 123, finish: 1, s: 100 })
  assert.deepEqual(seen, [join, { type: 'profile', ticket: 'signed' }, input])
  for (let i = 0; i < 58; i++) send(input)
  assert.equal(seen.length, 60)
  assert.equal(socket.code, 1008)

  for (const msg of [{ ...input, steer: 2 }, { ...input, tilt: '0' }, { ...input, jump: 1 },
    { type: 'ready', ready: true, start: 2 }, { type: 'finish' }, join]) {
    const peer = session(guard)
    peer.send(join)
    peer.send(msg)
    assert.deepEqual(peer.seen, [join])
    assert.equal(peer.socket.code, 1008)
  }
  const peer = session(guard)
  for (let i = 0; i < 9; i++) peer.socket.emit('ping')
  assert.equal(peer.socket.code, 1006)
})

test('The real server allows a shared network and blocks excess concurrent upgrades', async t => {
  const server = createServer()
  const stop = attachRush(server)
  t.after(() => { stop(); server.close() })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const url = 'ws://127.0.0.1:' + server.address().port + '/ws/rush'
  const open = () => once(new WebSocket(url), 'open')
  await Promise.all(Array.from({ length: 36 }, open))
  await assert.rejects(open(), /429/)
})

test('An optional input sequence survives the guard; anything else in its place is dropped', () => {
  const guard = rushGuard(() => 0)
  const { send, seen, socket } = session(guard)
  send(join)
  send({ ...input, seq: 7 })
  for (const seq of [0, -1, 1.5, '8', 2 ** 60, null]) send({ ...input, seq })
  assert.deepEqual(seen.slice(1), [{ ...input, seq: 7 }, ...Array(6).fill(input)])
  assert.equal(socket.code, undefined)
})

const podium = { type: 'state', mode: 'krasj', phase: 'results', inputs: [[0, 1]] }
const compactJoin = { type: 'join-krasj', room: 'ABC123', sameResults: true }

test('Krasj repeats are bounded, opt-in only and reset across phases', () => {
  let time = 0
  const guard = rushGuard(() => time)
  for (const msg of [join, { ...join, sameResults: true }, { ...compactJoin, sameResults: 'true' }]) {
    const legacy = session(guard)
    legacy.send(msg)
    for (let i = 0; i < 2; i++) legacy.peer.send(JSON.stringify(podium))
    assert.deepEqual(legacy.sent, [podium, podium])
  }
  const { send, seen, peer, sent } = session(guard)
  send(compactJoin)
  assert.equal(seen[0].sameResults, undefined)
  for (; time <= 10000; time += 500) peer.send(JSON.stringify(podium))
  assert.deepEqual(sent, [podium, ...Array(19).fill({ type: 'same' }), podium])
  const race = { ...podium, phase: 'race' }
  for (const packet of [race, race, podium]) peer.send(JSON.stringify(packet))
  assert.deepEqual(sent.slice(-3), [race, race, podium])
})

test('A slow browser or dropped relay packet cannot advance the last sent podium', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let time = 0, receive, from
  const router = rushRouter(
    { update: () => ({ owner: 'other-worker', until: 12000 }) },
    async (_, listener) => {
      receive = listener
      return { publish(batch) { from = batch[0].from }, close() {} }
    },
    'test-key', () => time,
  )
  t.after(() => router.stop())
  const { peer, send, seen, socket, sent } = session(rushGuard(() => time))
  send(compactJoin)
  await router.route(peer, seen[0], {})
  t.mock.timers.tick(1)
  assert.ok(from)
  const deliver = frame => receive([{ to: [from], out: JSON.stringify(frame) }])
  deliver(podium)
  time += 500
  deliver(podium)
  time += 1000 // one relay update lost
  deliver(podium)
  assert.deepEqual(sent, [podium, { type: 'same' }, podium])

  const changed = { ...podium, inputs: [[0, 2]] }
  socket.bufferedAmount = 65536
  time += 100
  deliver(changed)
  assert.equal(sent.length, 3)
  socket.bufferedAmount = 0
  time += 500
  deliver(changed)
  time += 500
  deliver(changed)
  assert.deepEqual(sent.slice(3), [changed, { type: 'same' }])
})

test('Only opted-in Rush lobby repeats compact, with full refresh after gaps or changes', () => {
  let now = 0
  const guard = rushGuard(() => now)
  const lobby = { type: 'state', mode: 'rush', phase: 'lobby', hostRemaining: 20 }
  for (const sameLobby of [undefined, 'true', true]) {
    const { send, peer, sent, seen } = session(guard)
    send({ ...join, sameLobby })
    assert.deepEqual(seen, [join])
    const changed = { ...lobby, hostRemaining: 19 }
    const race = { ...lobby, phase: 'race' }
    for (const frame of [lobby, lobby, changed, changed, race, race, lobby]) {
      now += sent.length === 3 ? 500 : 250
      peer.send(JSON.stringify(frame))
    }
    assert.deepEqual(sent, [lobby, sameLobby === true ? { type: 'same' } : lobby, changed, changed, race, race, lobby])
  }
})
