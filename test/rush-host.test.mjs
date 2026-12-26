import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'
import { WebSocket } from 'ws'
import { createRushHost } from '../rush-server.mjs'
import { connect } from '../src/rush/client.js'

test('Standalone rooms serve only health and accept only configured browser origins', async (t) => {
  for (const bad of ['', '*', 'https://game.example/', 'http://game.example', 'https://user@game.example']) {
    assert.throws(() => createRushHost(bad), /RUSH_ORIGINS/)
  }
  const { server, shutdown } = createRushHost('https://game.example, http://127.0.0.1:5173')
  t.after(shutdown)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const host = '127.0.0.1:' + server.address().port
  const url = 'ws://' + host + '/ws/rush'
  const health = await fetch('http://' + host + '/healthz')
  assert.equal(health.status, 200)
  assert.equal(health.headers.get('Cache-Control'), 'no-store')
  assert.equal(await health.text(), 'ok\n')
  assert.equal((await fetch('http://' + host + '/api/scores')).status, 404)
  for (const origin of [undefined, 'http://' + host, 'https://game.example.evil']) {
    const [error] = await once(new WebSocket(url, { origin }), 'error')
    assert.match(error.message, /403/)
  }
  for (const origin of ['https://game.example', 'http://127.0.0.1:5173']) {
    const peer = new WebSocket(url, { origin })
    await once(peer, 'open')
    peer.send(JSON.stringify({ type: 'join', room: 'new', name: 'Siri' }))
    const welcome = JSON.parse((await once(peer, 'message'))[0])
    assert.equal(welcome.type, 'profile')
    const invalid = new WebSocket(url, { origin })
    await once(invalid, 'open')
    invalid.send(
      JSON.stringify({ type: 'join', room: 'ABCDEF', name: 'Siri', token: 'expired', resume: true }),
    )
    assert.equal(JSON.parse((await once(invalid, 'message'))[0]).type, 'missing')
  }
})

test('A silent socket resumes without waiting for close and never handles late frames', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const sockets = []
  const previous = globalThis.WebSocket
  t.after(() => {
    globalThis.WebSocket = previous
    delete globalThis.location
  })
  globalThis.location = { href: 'http://localhost/fjordrush.html' }
  globalThis.WebSocket = class {
    static OPEN = 1
    readyState = 1
    constructor() {
      sockets.push(this)
    }
    close() {
      this.readyState = 2
    }
    send(raw) {
      this.packet = JSON.parse(raw)
    }
  }
  const retry = t.mock.fn()
  const link = connect(
    { type: 'join', room: 'new', name: 'Siri' },
    {
      welcome() {},
      update() {},
      retry,
      error: assert.fail,
    },
  )
  const [first] = sockets
  first.onopen()
  first.onmessage({ data: JSON.stringify({ type: 'welcome', room: 'ABCDEF', token: 'secret' }) })
  t.mock.timers.tick(2000)
  first.onmessage({ data: JSON.stringify({ type: 'state' }) })
  t.mock.timers.tick(2000)
  assert.equal(retry.mock.callCount(), 0)
  t.mock.timers.tick(200)
  assert.equal(first.onmessage, null)
  assert.equal(retry.mock.callCount(), 1)
  t.mock.timers.tick(200)
  sockets[1].onopen()
  assert.deepEqual(sockets[1].packet, {
    type: 'join',
    room: 'ABCDEF',
    name: 'Siri',
    token: 'secret',
    sameLobby: true,
    resume: true,
  })
  link.stop()
  t.mock.timers.tick(10000)
  assert.equal(sockets.length, 2)
})
