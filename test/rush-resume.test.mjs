import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkActivity, connect, takeSeat } from '../src/rush/client.js'
import { bindControls } from '../src/rush/controls.js'

function session(t) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 100000 })
  const original = globalThis.WebSocket
  t.after(() => {
    globalThis.WebSocket = original
    delete globalThis.location
    delete globalThis.sessionStorage
  })
  globalThis.location = { href: 'http://localhost/fjordrush.html?rom=ABCDEF' }
  const tab = new Map()
  globalThis.sessionStorage = {
    getItem: key => tab.get(key) ?? null,
    setItem: (key, value) => tab.set(key, value),
    removeItem: key => tab.delete(key),
  }
  const sockets = []
  globalThis.WebSocket = class {
    static OPEN = 1
    readyState = 1
    constructor() { sockets.push(this) }
    send(raw) { this.last = JSON.parse(raw) }
    receive(packet) { this.onmessage({ data: JSON.stringify(packet) }) }
    close() { this.readyState = 3 }
  }
  const callbacks = { profileId: 'one', welcome() {}, update() {}, retry() {}, error: t.mock.fn() }
  const link = connect({ type: 'join', room: 'public' }, callbacks)
  sockets[0].onopen()
  sockets[0].receive({ type: 'welcome', room: 'ABCDEF', token: 'first' })
  return { link, sockets, callbacks, tab }
}

test('Cancelled entry preview cannot overwrite room counts with a queued response', t => {
  const { sockets, link } = session(t)
  const show = t.mock.fn()
  const stop = checkActivity(show)
  sockets[1].onopen()
  stop()
  sockets[1].receive({ type: 'stats', online: 0 })
  sockets[1].onclose()
  assert.equal(show.mock.callCount(), 0)
  link.stop()
})

test('Refresh parks only this profile and room, never a shared invite or intentional leave', t => {
  const { link, sockets, callbacks, tab } = session(t)
  link.park()
  const [key, value] = [...tab][0]
  for (const args of [['ABCDEF', 'two', 'reload'], ['OTHER1', 'one', 'reload'], ['ABCDEF', 'one', 'navigate']]) {
    assert.equal(takeSeat(...args), undefined)
    tab.set(key, value)
  }
  const restore = () => takeSeat('ABCDEF', 'one', 'reload')
  const seat = restore()
  assert.equal(restore(), undefined)
  const resumed = connect({}, { ...callbacks, seat })
  sockets[1].onopen()
  assert.deepEqual(sockets[1].last, { type: 'join', room: 'ABCDEF', token: 'first', resume: true, sameLobby: true })
  sockets[1].receive({ type: 'welcome', room: 'ABCDEF', token: 'second' })
  resumed.stop()
  assert.deepEqual(sockets[1].last, { type: 'leave' })
  resumed.park()
  assert.equal(restore(), undefined)
  tab.set(key, value)
  t.mock.timers.tick(15000)
  assert.equal(restore(), undefined)
})

test('Retry survives a ten-second outage, uses the rotated token and terminates at 15 seconds', t => {
  const { sockets, callbacks } = session(t)
  const tick = ms => {
    for (let i = 0; i < ms; i += 100) t.mock.timers.tick(100)
  }
  sockets[0].onclose()
  tick(10700)
  const live = sockets.at(-1)
  live.onopen()
  assert.equal(live.last.token, 'first')
  live.receive({ type: 'welcome', room: 'ABCDEF', token: 'second' })
  live.onclose()
  tick(200)
  sockets.at(-1).onopen()
  assert.equal(sockets.at(-1).last.token, 'second')
  tick(14700)
  assert.equal(callbacks.error.mock.callCount(), 0)
  tick(100)
  assert.equal(callbacks.error.mock.callCount(), 1)
  assert.equal(sockets.at(-1).readyState, 3)
})

test('Local steering responds within one frame while waiting for an authoritative snapshot', t => {
  globalThis.window = new EventTarget()
  globalThis.document = Object.assign(new EventTarget(), {
    querySelectorAll: () => [{ dataset: { key: 'ArrowRight' }, classList: { toggle() {} } }],
  })
  t.after(() => {
    delete globalThis.document
    delete globalThis.window
  })
  const pad = bindControls(() => {}, () => true)
  const rider = Object.freeze({ lean: 0, tilt: 0, roll: 0, s: 78, x: 2, air: 0 })
  window.dispatchEvent(Object.assign(new Event('keydown'), { code: 'ArrowRight' }))
  const frame = pad.predict(rider, 1 / 60)
  assert.ok(frame.lean > 0 && frame.roll < 0)
  assert.equal(frame.s, rider.s)
  assert.equal(frame.x, rider.x)
  const fallen = { ...rider, fall: 1 }
  assert.equal(pad.predict(fallen, 1 / 60), fallen)
  window.dispatchEvent(new Event('blur'))
  assert.equal(pad.read().steer, 0)
})

test('Repeated lobbies preserve fresh updates and cannot cross a disconnect or phase change', t => {
  const { sockets, link, callbacks } = session(t)
  const frames = []
  callbacks.update = frame => frames.push(frame)
  const first = sockets[0]
  assert.equal(first.last.sameLobby, true)
  const lobby = { type: 'state', mode: 'rush', phase: 'lobby', players: [{ ready: true }] }
  first.receive(lobby)
  frames[0].players[0].ready = false
  first.receive({ type: 'same' })
  assert.equal(frames[1].players[0].ready, true)
  first.receive({ ...lobby, phase: 'countdown' })
  first.receive({ type: 'same' })
  assert.equal(frames.length, 3)
  first.receive(lobby)
  first.onclose({ code: 1006 })
  t.mock.timers.tick(200)
  const resumed = sockets[1]
  resumed.onopen()
  assert.equal(resumed.last.sameLobby, true)
  resumed.receive({ type: 'welcome', room: 'ABCDEF', token: 'second' })
  resumed.receive({ type: 'same' })
  assert.equal(frames.length, 4)
  resumed.receive(lobby)
  resumed.receive({ type: 'same' })
  assert.equal(frames.length, 6)
  link.stop()
})
