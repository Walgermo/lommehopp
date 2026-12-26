import assert from 'node:assert/strict'
import { test } from 'node:test'
import { HZ, groundHeight } from '../src/krasj/physics.js'
import { advance, freshRun, watchRun, encodeRun, decodeRun } from '../src/krasj/run.js'
import { onlineRun } from '../src/krasj/online-run.js'
import { KrasjRoom } from '../src/krasj/room.js'
import { connectRoom, takeSeat } from '../src/multiplayer/connection.js'

function snapshot(tick, inputs, riders = []) {
  return {
    phase: 'race',
    round: 3,
    time: (tick + 24) / HZ,
    inputs,
    riders: [{ id: 'local', tick }, ...riders],
  }
}

test('Krasj predicts changed masks immediately and corrects delayed edges without losing unconfirmed inputs', () => {
  const sent = []
  const match = onlineRun('local', (m) => sent.push(m))
  match.receive(snapshot(0, []), 0)
  match.step(0, () => 5)
  match.step(50, () => 9)
  assert.deepEqual(sent, [
    { type: 'input', round: 3, tick: 0, mask: 5 },
    { type: 'input', round: 3, tick: 24, mask: 9 },
  ])
  const predicted = match.run
  match.receive(snapshot(16, [[0, 5]]), 133)
  assert.equal(match.run, predicted)
  match.receive(snapshot(22, [[3, 5]]), 180)
  assert.deepEqual(match.inputs, [
    [3, 5],
    [24, 9],
  ])
  const expected = freshRun()
  for (let i = 0; i < 30; i++) advance(expected, i < 3 ? 0 : i < 24 ? 5 : 9)
  assert.deepEqual(match.run, expected)
  match.receive(
    snapshot(350, [
      [3, 5],
      [24, 9],
      [60, 1],
    ]),
    3000,
  )
  assert.equal(match.run.tick, 350)
  assert.deepEqual(match.inputs, [
    [3, 5],
    [24, 9],
    [60, 1],
  ])
  match.step(8000, () => 1)
  assert.ok(match.run.tick <= 405)
  assert.equal(sent.length, 2)
})

test('Remote positions are projected onto the real slope and never feed local simulation', () => {
  const match = onlineRun('local', assert.fail)
  const rival = { ...freshRun(), id: 'away', x: 4, s: 18, vx: 0.4, v: 22 }
  const original = structuredClone(rival)
  match.receive(snapshot(0, [], [rival, { ...rival, id: 'out', dnf: true }]), 0)
  const ghosts = match.step(0, () => 0)
  assert.equal(ghosts.length, 1)
  assert.equal(ghosts[0].s, 22.4)
  assert.equal(ghosts[0].y, groundHeight(22.4, ghosts[0].x))
  assert.deepEqual(rival, original)
  const solo = freshRun()
  while (solo.tick < match.run.tick) advance(solo, 0)
  assert.deepEqual(match.run, solo)
})

test('Rejoining mid-race or at results reproduces the full server score, break order and shareable replay', () => {
  const room = new KrasjRoom('NC1234', false)
  let latest
  const peer = {
    readyState: 1,
    bufferedAmount: 0,
    send(s) {
      latest = JSON.parse(s)
    },
  }
  const p = room.join(peer, {}, 0, { id: 'p', name: 'Ada' })
  room.join({ ...peer, send() {} }, {}, 0, { id: 'q', name: 'Kim' })
  room.receive(p, { type: 'start' }, 0)
  const connect = () => onlineRun(p.id, (msg) => room.receive(p, msg, now))
  let match = connect(),
    now = 0,
    prev
  for (now = 0; now < 40000; now += 16) {
    room.advance(now)
    if (latest === prev) continue
    prev = latest
    if (now > 7500 && now < 7570) match = connect()
    match.receive(latest, now)
    match.step(now, () => (match.run.tick < 215 ? 9 : 1))
    if (latest.phase === 'results') break
  }
  assert.equal(latest.phase, 'results')
  assert.equal(match.run.done, true)
  const server = room.entries.get(p.id)
  assert.ok(server.run.hits > 0)
  assert.deepEqual(match.inputs, server.inputs)
  assert.equal(match.run.score, server.run.score)
  assert.deepEqual(match.run.events, server.run.events)
  const resumed = connect()
  resumed.receive(latest, now + 2500)
  const replay = watchRun(decodeRun(encodeRun(resumed.inputs)).inputs)
  assert.deepEqual(resumed.run, replay)
  assert.deepEqual(resumed.run, match.run)
})

test('Krasj reconnects only to its own room with a private, mode-specific seat', (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 100000 })
  const old = globalThis.WebSocket
  t.after(() => {
    globalThis.WebSocket = old
    delete globalThis.location
    delete globalThis.sessionStorage
  })
  globalThis.location = { href: 'http://localhost/krasj.html?room=ABC123' }
  const store = new Map()
  globalThis.sessionStorage = {
    getItem: (k) => store.get(k),
    setItem: (k, v) => store.set(k, v),
    removeItem: (k) => store.delete(k),
  }
  const sockets = []
  globalThis.WebSocket = class {
    static OPEN = 1
    readyState = 1
    constructor() {
      sockets.push(this)
    }
    send(raw) {
      this.last = JSON.parse(raw)
    }
    close() {
      this.readyState = 3
    }
  }
  const opts = { profileId: 'Ada', update: t.mock.fn(), welcome() {}, retry: t.mock.fn(), error: t.mock.fn() }
  const join = { type: 'join-krasj', mode: 'krasj', room: 'new' }
  const link = connectRoom(join, opts)
  sockets[0].onopen()
  sockets[0].onmessage({
    data: JSON.stringify({ type: 'welcome', mode: 'krasj', room: 'ABC123', token: 'first' }),
  })
  assert.equal(sockets[0].last.sameResults, true)
  sockets[0].onmessage({ data: '{"type":"state","mode":"krasj","phase":"results"}' })
  for (let i = 0; i < 6; i++) {
    t.mock.timers.tick(500)
    sockets[0].onmessage({ data: '{"type":"same"}' })
  }
  assert.equal(opts.update.mock.callCount(), 1)
  assert.equal(opts.retry.mock.callCount(), 0)
  // A delayed heartbeat after the next round cannot mask a disconnect.
  sockets[0].onmessage({ data: '{"type":"state","mode":"krasj","phase":"countdown"}' })
  t.mock.timers.tick(1500)
  sockets[0].onmessage({ data: '{"type":"same"}' })
  t.mock.timers.tick(700)
  assert.equal(opts.retry.mock.callCount(), 1)
  t.mock.timers.tick(200)
  const resumed = sockets.at(-1)
  resumed.onopen()
  assert.equal(resumed.last.resume, true)
  assert.equal(resumed.last.sameResults, true)
  resumed.onmessage({
    data: JSON.stringify({ type: 'welcome', mode: 'krasj', room: 'ABC123', token: 'second' }),
  })
  t.mock.timers.tick(1500)
  resumed.onmessage({ data: '{"type":"same"}' })
  t.mock.timers.tick(700)
  assert.equal(opts.retry.mock.callCount(), 2)
  assert.equal(opts.update.mock.callCount(), 2)
  link.park()
  assert.equal(takeSeat('ABC123', 'Ada', 'reload'), undefined)
  const seat = takeSeat('ABC123', 'Ada', 'reload', 'krasj')
  assert.equal(seat.token, 'second')
  const restored = connectRoom(join, { ...opts, seat })
  sockets[2].onopen()
  assert.deepEqual(sockets[2].last, { ...join, sameResults: true, room: 'ABC123', resume: true, token: 'second' })
  sockets[2].onmessage({
    data: JSON.stringify({ type: 'welcome', mode: 'rush', room: 'ABC123', token: 'invalid' }),
  })
  assert.equal(opts.error.mock.callCount(), 1)
  assert.equal(sockets[2].readyState, 3)
  restored.stop()
})
