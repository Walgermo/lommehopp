import assert from 'node:assert/strict'
import { test } from 'node:test'
import { once } from 'node:events'
import { createHash } from 'node:crypto'
import { protection } from '../integrity.mjs'
import { createApp } from '../server.mjs'
const key = 'test-moderator'
const adminHash = createHash('sha256').update(key).digest('hex')
const skier = { name: 'Siri', start: 0, inputs: [] }
const owner = 'a'.repeat(64)
const other = 'b'.repeat(64)
async function fixture(t) {
  let now = Date.parse('2026-12-16T12:00:00Z')
  const server = createApp({ dbPath: ':memory:', adminHash, now: () => now })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const base = 'http://127.0.0.1:' + server.address().port + '/api/'
  function post(path, data, headers = {}) {
    return fetch(base + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(data),
    })
  }
  const issue = async (data = skier, query = '') =>
    (await (await post('ticket' + query, data, { Authorization: 'Bearer ' + owner })).json()).ticket
  const submit = (ticket, data = skier, query = '', who = owner) =>
    post('scores' + query, data, { Authorization: 'Bearer ' + who, 'x-run-ticket': ticket })
  const list = async () => (await (await fetch(base + 'scores')).json()).scores
  return { post, issue, submit, list, advance: (ms) => (now += ms) }
}
test('Signed attempts bind the browser, name, hill, model, start and expiry', async (t) => {
  const { post, issue, submit, advance, list } = await fixture(t)
  assert.equal((await post('scores', skier)).status, 401)
  const id = await issue()
  for (const change of [{ start: 1 }, { name: 'Rita' }, { model: 'gold' }])
    assert.equal((await submit(id, { ...skier, ...change })).status, 403)
  assert.equal((await submit(id, skier, '?sport=jump')).status, 403)
  assert.equal((await submit(id, skier, '', other)).status, 403)
  assert.equal((await submit(id + '.')).status, 403)
  advance(31 * 60000)
  assert.equal((await submit(id)).status, 403)
  assert.deepEqual(await list(), [])
})
test('A guest keeps a name across sessions and the downhill and crash boards share only matching runs', async (t) => {
  const { post, issue, submit, advance, list } = await fixture(t)
  const id = await issue()
  advance(25000)
  assert.equal((await submit(id)).status, 200)
  assert.equal((await submit(id)).status, 409)
  const restore = { ...skier, restore: true, name: '  SIRI ' }
  assert.equal((await post('ticket', restore, { Authorization: 'Bearer ' + other })).status, 403)
  assert.equal(
    (await post('ticket', { ...restore, restore: false }, { Authorization: 'Bearer ' + other })).status,
    409,
  )
  assert.equal((await post('ticket', restore, { Authorization: 'Bearer ' + owner })).status, 200)
  assert.deepEqual(Object.keys((await list())[0]).sort(), ['ms', 'name'])
  const path = '?sport=tur&seed=123456'
  const ski = { ...skier, ticks: 3071 }
  const run = await issue(ski, path)
  advance(22000)
  assert.equal((await submit(run, ski, path + '&scoring=fall')).status, 200)
  assert.equal((await submit(run, { ...ski, ticks: 300 }, path)).status, 409)
  assert.equal((await submit(run, ski, path)).status, 200)
  const auth = await post('admin', { action: 'login', key })
  const cookie = auth.headers.get('set-cookie').split(';')[0]
  for (const kind of ['tur5-123456', 'fall', 'tur-123456', 'tur3-123456', 'tur4-123456']) {
    const { rows } = await (await post('admin', { action: 'list', kind }, { cookie })).json()
    assert.deepEqual(
      rows.map((row) => row.version),
      kind === 'tur5-123456' || kind === 'fall' ? [5] : [],
    )
  }
})
test('Unrealistically fast results stay private until a moderator approves. Access expires.', async (t) => {
  const { post, issue, submit, list, advance } = await fixture(t)
  const res = await (await submit(await issue())).json()
  assert.ok(res.pending)
  assert.deepEqual(await list(), [])
  assert.equal((await post('admin', { action: 'list', kind: 'race' })).status, 401)
  assert.equal((await post('admin', { action: 'login', key: 'wrong' })).status, 401)
  const auth = await post('admin', { action: 'login', key })
  const cookie = auth.headers.get('set-cookie')
  assert.match(cookie, /HttpOnly; SameSite=Strict/)
  const admin = (action, id) => post('admin', { action, id, kind: 'race' }, { cookie: cookie.split(';')[0] })
  const {
    rows: [row],
  } = await (await admin('list')).json()
  assert.equal(row.status, 'pending')
  assert.ok(row.reasons.length)
  assert.ok(row.replay)
  assert.deepEqual((await (await admin('replay', row.id)).json()).inputs, [])
  await admin('approve', row.id)
  assert.deepEqual(await list(), [{ name: skier.name, ms: res.ms }])
  await admin('hide', row.id)
  assert.deepEqual(await list(), [])
  advance(3601000)
  assert.equal((await admin('approve', row.id)).status, 401)
})

test('Moderator can review both daily records and hiding one preserves the other', async (t) => {
  const { post, issue, advance, submit } = await fixture(t)
  const query = '?sport=tur&seed=123456'
  for (const [start, ticks] of [
    [-2, 3094],
    [0, 3071],
  ]) {
    const run = { ...skier, start, ticks }
    const ticket = await issue(run, query)
    advance(25000)
    const response = await submit(ticket, run, query)
    assert.equal(response.status, 200)
  }
  const auth = await post('admin', { action: 'login', key })
  const cookie = auth.headers.get('set-cookie').split(';')[0]
  const kind = 'tur5-123456'
  const { rows } = await (await post('admin', { action: 'list', kind }, { cookie })).json()
  assert.deepEqual(
    rows.map((r) => r.jumpCm),
    [376, 395],
  )
  const res = await post('admin', { action: 'hide', kind, id: rows[1].id }, { cookie })
  assert.equal(res.status, 200)
  const list = await (await fetch(new URL('/api/scores' + query + '&scoring=distance', res.url))).json()
  assert.deepEqual(list.scores, [{ name: skier.name, ms: 376 }])
  const combined = await fetch(new URL('/api/scores?sport=tur&scope=all&scoring=distance', res.url))
  assert.deepEqual((await combined.json()).scores, [{ name: skier.name, ms: 376, seed: 123456 }])
})

test('Every verified run counts once, including ties, falls and retries after a lost response', async (t) => {
  const { issue, advance, submit, post, list } = await fixture(t)
  const ticket = await issue()
  advance(25000)
  const result = await submit(ticket)
  const stats = async () => (await fetch(new URL('/api/scores?stats=today', result.url))).json()
  const retry = (data) =>
    post('scores', data, {
      Authorization: 'Bearer ' + owner,
      'X-Run-Ticket': ticket,
      'X-Run-Retry': '1',
    })
  assert.deepEqual(await (await retry(skier)).json(), await result.json())
  assert.equal((await retry({ ...skier, inputs: [[0, 1]] })).status, 409)
  const second = await issue()
  advance(24000)
  assert.equal((await (await submit(second)).json()).improved, false)
  assert.equal((await list()).length, 1)
  const path = '?sport=tur&seed=123456'
  const ski = { ...skier, ticks: 3071 }
  const tour = await issue(ski, path)
  advance(22000)
  assert.equal((await submit(tour, ski, path + '&scoring=fall')).status, 200)
  assert.equal((await submit(tour, ski, path)).status, 200)
  const today = await stats()
  assert.deepEqual(today.rounds, { race: 2, jump: 0, tur: 1 })
  assert.equal(today.players, 1)
  assert.equal(today.partial, false)
  advance(86400000)
  assert.equal((await stats()).players, 0)
})

test('Concurrent daily stats share one scan, retry a dropped page and expire after 30 seconds', async () => {
  let now = 0
  let scans = 0
  const vault = {
    async *keys() {
      scans++
      yield 'race/player/one'
      if (scans === 1) throw Error('dropped page')
      yield 'race/player/two'
    },
  }
  const { stats } = protection({ vault }, () => now)
  const read = () => stats('2026-12-16')
  const burst = () => Array.from({ length: 20 }, read)
  await Promise.all(burst().map((request) => assert.rejects(request, /dropped page/)))
  assert.equal(scans, 1)
  for (const result of await Promise.all(burst())) {
    assert.equal(result.players, 1)
    assert.equal(result.rounds.race, 2)
  }
  assert.equal(scans, 2)
  now = 29999
  await read()
  assert.equal(scans, 2)
  now = 30000
  await read()
  assert.equal(scans, 3)
})

test('A late scan cannot restore stale stats after a successful submission', async () => {
  const day = '2026-12-16'
  const rows = new Map()
  const paused = Promise.withResolvers()
  let scans = 0
  const vault = {
    read: (key) => rows.get(key),
    update(key, change) {
      const value = change(rows.get(key))
      rows.set(key, value)
      return value
    },
    async *keys(prefix) {
      const keys = [...rows.keys()].filter((key) => key.startsWith(prefix))
      if (++scans === 1) await paused.promise
      for (const key of keys) yield key.slice(prefix.length)
    },
  }
  const { stats, issue, submit } = protection({ vault }, () => 10000, undefined, 'test')
  const first = stats(day)
  const req = { headers: { authorization: 'Bearer ' + owner } }
  const { ticket } = await issue(req, skier, 'race')
  req.headers['x-run-ticket'] = ticket
  await submit(req, skier, { sport: 'race', kind: 'race', day }, () => ({ ...skier, ms: 1, ticks: 1 }))
  assert.equal((await stats(day)).players, 1)
  paused.resolve()
  assert.equal((await first).players, 0)
  assert.equal((await stats(day)).players, 1)
  assert.equal(scans, 2)
})

test("A dropped page from yesterday cannot evict today's stats", async () => {
  const paused = Promise.withResolvers()
  let scans = 0
  const vault = {
    async *keys() {
      if (++scans === 1) await paused.promise
      yield 'jump/player/one'
    },
  }
  const { stats } = protection({ vault }, Date.now)
  const yesterday = stats('2026-12-16')
  assert.equal((await stats('2026-12-17')).day, '2026-12-17')
  paused.reject(Error('disconnected'))
  await assert.rejects(yesterday, /disconnected/)
  await stats('2026-12-17')
  assert.equal(scans, 2)
})

test('cold identity requests share a key read and retry together after a dropped read', async () => {
  let reads = 0
  const guard = protection({
    vault: {
      async read(key) {
        assert.equal(key, 'signing-key')
        if (++reads === 1) throw Error('offline')
        return 'fixture'
      },
    },
  }, Date.now)
  const requests = Array.from({ length: 32 }, (_, i) => ({
    headers: { authorization: 'Bearer ' + String(i).padStart(64, '0') },
  }))
  await Promise.all(requests.map(req => assert.rejects(guard.identity(req), /offline/)))
  assert.equal(reads, 1)
  const identities = await Promise.all(requests.map(guard.identity))
  assert.equal(reads, 2)
  assert.equal(new Set(identities.map(row => row.owner)).size, requests.length)
  assert.deepEqual(await Promise.all(requests.map(guard.identity)), identities)
  assert.equal(reads, 2)
})

test('a stalled key read cannot block new identity requests indefinitely', async () => {
  let at = 0, reads = 0, release
  const stalled = new Promise(resolve => { release = resolve })
  const vault = { read: () => (++reads === 1 ? stalled : 'fixture') }
  const guard = protection({ vault }, () => at)
  const req = { headers: { authorization: 'Bearer ' + owner } }
  const first = guard.identity(req)
  at += 250
  const next = await guard.identity(req)
  release('stale')
  assert.deepEqual(await first, next)
  assert.deepEqual(await guard.identity(req), next)
  assert.equal(reads, 2)
})

test('a successful slow read warms the identity cache even while a second read is stalled', async () => {
  let at = 0
  const reads = []
  const vault = { read: () => new Promise(resolve => reads.push(resolve)) }
  const guard = protection({ vault }, () => at)
  const req = { headers: { authorization: 'Bearer ' + owner } }
  const first = guard.identity(req)
  at += 260
  const second = guard.identity(req)
  reads[0]('fixture')
  await new Promise(resolve => setImmediate(resolve))
  at += 260
  const third = guard.identity(req)
  assert.equal(reads.length, 2)
  reads[1]('fixture')
  const expected = await first
  assert.deepEqual(await second, expected)
  assert.deepEqual(await third, expected)
})
