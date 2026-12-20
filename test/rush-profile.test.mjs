import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import { WebSocket } from 'ws'
import { createApp } from '../server.mjs'
import { testInbox } from '../tools/test-inbox.mjs'

import { createRushHost } from '../rush-server.mjs'

test('Two registered players share a standalone room. Codes, replays and forged names cannot bypass a profile.', async (t) => {
  const { auth, proof } = testInbox()
  const game = createApp({ auth, dbPath: ':memory:' })
  game.listen(0, '127.0.0.1')
  await once(game, 'listening')
  const origin = 'http://127.0.0.1:' + game.address().port
  const host = createRushHost(origin)
  host.server.listen(0, '127.0.0.1')
  await once(host.server, 'listening')
  t.after(() => {
    host.shutdown()
    game.close()
  })
  const url = 'ws://127.0.0.1:' + host.server.address().port + '/ws/rush'
  const profile = async (key, action, data = {}, status = 200) => {
    const res = await fetch(origin + '/api/profile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
      body: JSON.stringify({ action, ...data }),
    })
    assert.equal(res.status, status)
    return res.json()
  }
  const a = 'a'.repeat(64),
    b = 'b'.repeat(64)
  const { profile: first } = await profile(a, 'register', {
    ...(await proof('Siri@example.com')),
    name: 'Siri',
  })
  await profile(b, 'register', { ...(await proof('Per@example.com')), name: 'Per' })
  await profile(a, 'rush', { challenge: 42 }, 400)
  const join = async (room = 'public', extra = {}) => {
    const peer = new WebSocket(url, { origin })
    await once(peer, 'open')
    async function next(packet) {
      if (packet) peer.send(JSON.stringify(packet))
      return JSON.parse((await once(peer, 'message', { signal: AbortSignal.timeout(3000) }))[0])
    }
    const response = await next({ type: 'join', room, name: 'Fake', ...extra })
    async function enter(key) {
      const { ticket } = await profile(key, 'rush', { challenge: response.challenge })
      const welcome = await next({ type: 'profile', ticket })
      return { ticket, ...welcome }
    }
    return { peer, response, next, enter }
  }
  const one = await join()
  assert.equal(one.response.type, 'profile')
  await profile('d'.repeat(64), 'rush', { challenge: one.response.challenge }, 404)
  const welcome = await one.enter(a)
  assert.equal(welcome.type, 'welcome')
  const body = Buffer.from(welcome.ticket.split('.')[0], 'base64url').toString()
  for (const secret of [a, first.id, 'wardrobe']) assert.ok(!body.includes(secret))
  const code = welcome.room
  const replay = await join(code)
  assert.equal(replay.response.type, 'profile')
  assert.equal((await replay.next({ type: 'profile', ticket: welcome.ticket })).type, 'error')
  const duplicate = await join()
  assert.equal((await duplicate.enter(a)).type, 'error')
  const forged = await join(code)
  const { ticket } = await profile(b, 'rush', { challenge: forged.response.challenge })
  const fake = ticket.split('.')[0] + '.' + 'a'.repeat(86)
  assert.equal((await forged.next({ type: 'profile', ticket: fake })).type, 'error')
  assert.equal((await join(code, { resume: true, token: 'fake' })).response.type, 'error')
  const two = await join(code)
  assert.equal((await two.enter(b)).room, code)
  // Wardrobe and activity can arrive before the first simulation snapshot.
  let state
  do { state = await two.next() } while (state.type !== 'state')
  assert.deepEqual(
    state.players.map((p) => p.name),
    ['Siri', 'Per'],
  )
  assert.ok(!JSON.stringify(state).includes(JSON.parse(body).id))
  const resumed = await join(code, { resume: true, token: welcome.token })
  assert.equal(resumed.response.id, welcome.id)
  const privateRoom = await join('new')
  assert.equal(privateRoom.response.type, 'profile')
  await profile('c'.repeat(64), 'register', { ...(await proof('Liv@example.com')), name: 'Liv' })
  const invite = await privateRoom.enter('c'.repeat(64))
  assert.equal(invite.type, 'welcome')
  const guest = await join(invite.room)
  assert.equal(guest.response.type, 'profile')
  assert.equal((await guest.next({ type: 'profile', ticket: invite.ticket })).type, 'error')
})

test('The Vercel WebSocket stays closed in production even with the preview flag set', async (t) => {
  const old = { ...process.env }
  let server
  try {
    process.env.VERCEL_ENV = 'production'
    process.env.RUSH_PREVIEW = '1'
    delete process.env.RUSH_BETA
    server = (await import('../api/rush.mjs?prod')).default
  } finally {
    for (const key of ['VERCEL_ENV', 'RUSH_PREVIEW', 'RUSH_BETA']) {
      if (old[key] == null) delete process.env[key]
      else process.env[key] = old[key]
    }
  }
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const host = '127.0.0.1:' + server.address().port
  const [error] = await once(new WebSocket('ws://' + host + '/api/rush'), 'error')
  assert.match(error.message, /404/)
})

test('Only multiplayer pages may connect directly to a configured standalone host', async t => {
  const rush = 'wss://rooms.example.org'
  const game = createApp({ dbPath: ':memory:', rush })
  game.listen(0, '127.0.0.1')
  await once(game, 'listening')
  t.after(() => game.close())
  const origin = 'http://127.0.0.1:' + game.address().port
  for (const path of ['/krasj.html?room=ABCDEF', '/fjordrush.html', '/krasj.html.extra', '/vannsklie.html']) {
    const res = await fetch(origin + path)
    const policy = res.headers.get('content-security-policy')
    assert.equal(policy.includes(rush), path === '/fjordrush.html' || path.startsWith('/krasj.html?'), path)
    await res.body?.cancel()
  }
})
