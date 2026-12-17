// Run against a dedicated test host. Never create rooms on a public server by default.
import assert from 'node:assert/strict'
import { WebSocket } from 'ws'

import { once } from 'node:events'
import { createRushHost } from '../rush-server.mjs'
import { rushIssuer } from '../rush-auth.mjs'

const origin = 'http://127.0.0.1:5173'
const issuer = rushIssuer({ update: (_, fn) => fn(null) })
const host = createRushHost(origin, '/ws/rush', await issuer.publicKey())
host.server.listen(0, '127.0.0.1')
await once(host.server, 'listening')
const url = 'ws://127.0.0.1:' + host.server.address().port + '/ws/rush'
const sockets = new Set()
const gaps = []
let bytes = 0,
  frames = 0,
  resumed = false

function player(i, room) {
  let socket,
    id,
    token,
    lastTime = -1,
    lastPacket = 0,
    lastInput = -1
  const joined = Promise.withResolvers()
  const result = Promise.withResolvers()
  const send = (msg) => socket.send(JSON.stringify(msg))
  function connect() {
    const peer = new WebSocket(url, { origin })
    socket = peer
    sockets.add(socket)
    socket.on('open', () => send({ type: 'join', room, name: 'Test ' + i, token, resume: !!token }))
    socket.on('error', (err) => {
      throw err
    })
    socket.on('close', (code) => {
      if (sockets.has(peer)) throw new Error('Unexpected disconnect ' + code)
    })
    socket.on('message', async (raw) => {
      const msg = JSON.parse(raw)
      if (msg.type === 'profile') {
        const ticket = await issuer.issue({ id: String(i), name: 'Test ' + i }, msg.challenge)
        return send({ type: 'profile', ticket })
      }
      if (msg.type === 'error') throw new Error(msg.message)
      if (msg.type === 'welcome') {
        if (id) {
          assert.equal(msg.id, id)
          resumed = true
        }
        room = msg.room
        id = msg.id
        token = msg.token
        joined.resolve(room)
        return
      }
      if (msg.phase === 'results') return result.resolve(msg.riders)
      if (msg.phase !== 'race') return
      assert.equal(msg.riders.length, 12)
      assert.ok(msg.time >= lastTime)
      lastTime = msg.time
      const now = performance.now()
      if (lastPacket) gaps.push(now - lastPacket)
      lastPacket = now
      bytes += raw.length
      frames++
      if (i === 11 && msg.time >= 4 && !resumed) {
        sockets.delete(socket)
        socket.terminate()
        lastPacket = 0
        setTimeout(connect, 500)
      } else if (msg.time - lastInput >= 0.09) {
        send({ type: 'input', steer: 0, tilt: 0, jump: false })
        lastInput = msg.time
      }
    })
  }
  connect()
  return {
    joined: joined.promise,
    ready: () => send({ type: 'ready', ready: true, start: (i - 5.5) / 8 }),
    result: result.promise,
  }
}

const timeout = setTimeout(() => {
  throw new Error('Race timed out')
}, 135000)
try {
  const first = player(0, 'new')
  const room = await first.joined
  const clients = [first, ...Array.from({ length: 11 }, (_, i) => player(i + 1, room))]
  await Promise.all(clients.map((client) => client.joined))
  for (const client of clients) client.ready()
  const [riders, ...others] = await Promise.all(clients.map((client) => client.result))
  assert.ok(resumed)
  for (const other of others) assert.deepEqual(other, riders)
  assert.ok(riders.every((r) => r.dnf || r.finish > 0))
  const times = riders.map((r) => r.finish).filter((ms) => ms > 0)
  assert.ok(times.length > 0)
  gaps.sort((a, b) => a - b)
  console.log({
    clients: clients.length,
    resumed,
    identicalResults: true,
    finished: times.length,
    firstMs: Math.min(...times),
    lastMs: Math.max(...times),
    frames,
    bytes,
    p95GapMs: Math.round(gaps[Math.floor(gaps.length * 0.95)]),
    maxGapMs: Math.round(gaps.at(-1)),
  })
} finally {
  clearTimeout(timeout)
  for (const socket of sockets) socket.terminate()
  sockets.clear()
  host.shutdown()
}
