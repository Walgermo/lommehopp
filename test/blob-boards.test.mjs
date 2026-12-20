import { gameClock, gameFetch } from './attempt.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { blobBoards } from '../blob-boards.mjs'
import { createHandler } from '../server.mjs'

// Two clients backed by the same origin with no shared process state.
function store() {
  const objects = new Map()
  let version = 0
  class BlobPreconditionFailedError extends Error {}
  const sdk = () => ({
    BlobPreconditionFailedError,
    async list({ prefix, cursor }) {
      const paths = [...objects.keys()].filter((key) => key.startsWith(prefix)).sort()
      const i = Number(cursor) || 0
      const blobs = paths.slice(i, i + 1).map((pathname) => ({ pathname, etag: objects.get(pathname).etag }))
      return { blobs, hasMore: i + 1 < paths.length, cursor: String(i + 1) }
    },
    async get(key, opts) {
      assert.equal(opts.access, 'private')
      assert.equal(opts.useCache, false)
      const current = objects.get(key)
      if (!current) return null
      return {
        blob: { etag: current.value.length > 1000 ? 'W/' + current.etag : current.etag },
        stream: new Response(current.value).body,
      }
    },
    async put(key, value, opts) {
      assert.equal(opts.access, 'private')
      assert.equal(opts.addRandomSuffix, false)
      const current = objects.get(key)
      if (opts.ifMatch) {
        if (opts.ifMatch !== current?.etag) throw new BlobPreconditionFailedError()
      } else if (!opts.allowOverwrite && current) throw Error('Already exists')
      objects.set(key, { value, etag: '"version-' + ++version + '"' })
    },
  })
  return () => blobBoards({ sdk })
}

test('Dagens runder leses over alle sider i privat lagring og avgrenses til valgt dato', async () => {
  const open = store()
  const folder = 'results/2026-12-16/'
  for (const key of [folder + 'race/a-1', folder + 'tur/a-2', 'results/2026-12-15/jump/b-3'])
    await open().vault.update(key, () => ({}))
  assert.deepEqual(await Array.fromAsync(open().vault.keys(folder)), ['race/a-1', 'tur/a-2'])
})

test('Samtidige opprettelser og oppdateringer beholder begge spillernes resultater', async () => {
  const open = store()
  const day = '2026-12-15'
  const a = open().race
  const b = open().race
  await Promise.all([a.save(day, 'B', 7000), b.save(day, 'A', 8000)])
  await Promise.all([a.save(day, 'b', 6000), b.save(day, 'a', 6100)])
  assert.equal((await a.save(day, 'A', 6900)).improved, false)
  assert.equal((await a.save(day, 'A', 6100)).improved, false)
  assert.equal((await a.save('2026-12-16', 'A', 6900)).improved, true)
  assert.equal((await a.save('2026-12-16', 'A', 6400)).improved, true)
  assert.deepEqual(await open().race.list('', day), [
    { name: 'b', ms: 6000 },
    { name: 'a', ms: 6100 },
  ])
})

test('Private resultatdata skiller perioder, øvelser, fjell og delingskort', async () => {
  const open = store()
  const jump = open().jump
  const day = '2026-12-15'
  await jump.save('2026-12-01', 'Fjell', 520)
  await jump.save('2026-12-07', 'Fjell', 499)
  await jump.save('2026-12-14', 'Fjell', 455)
  await jump.save(day, 'Fjell', 400)
  await jump.save(day, 'Fjell', 410)
  await jump.save(day, 'Anita', 520)
  const check = async (from, ms) =>
    assert.deepEqual(await open().jump.list(from, day), [
      { name: 'Anita', ms: 520 },
      { name: 'Fjell', ms },
    ])
  await check(day, 410)
  await check('2026-12-14', 455)
  await check('', 520)
  assert.deepEqual(await open().race.list('', day), [])
  const tour = open().free(-123456)
  await tour.save(day, 'Vinter', 80)
  await tour.remember(80)
  assert.equal(await open().free(-123456).known(80), true)
  for (const other of [open().free(-123457), open().free(123456), open().race]) {
    assert.equal(await other.known(80), false)
    assert.deepEqual(await other.list('', day), [])
  }
})

test('Node-funksjonen verifiserer forhåndstolket JSON og deler resultat på tvers av instanser', async (t) => {
  const open = store()
  const attemptNow = gameClock()
  const server = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    if (chunks.length) req.body = JSON.parse(Buffer.concat(chunks))
    const handler = createHandler({ attemptNow, storage: open() })
    await handler(req, res)
    handler.close()
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const base = 'http://127.0.0.1:' + server.address().port
  const post = async (endpoint) =>
    gameFetch(base + endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Prøve', ms: 1, start: 0, inputs: [] }),
    })
  const { ms, rank } = await (await post('/api/scores')).json()
  assert.ok(ms > 1000)
  assert.equal(rank, 1)
  const { scores } = await (await fetch(base + '/api/scores')).json()
  assert.deepEqual(scores, [{ name: 'Prøve', ms }])
  const { path } = await (await post('/api/challenge')).json()
  assert.equal(path, '/duell/' + ms)
  assert.equal((await fetch(base + path + '.png')).status, 200)
})

test('Delt lagring beholder detaljene fra beste hopp og beste fall separat', async () => {
  const open = store()
  const day = '2026-12-15'
  await open().points.save(day, 'Ski', 900, { cm: 261 })
  await open().points.save(day, 'Ski', 920, { cm: 258 })
  await open().points.save(day, 'Ski', 850, { cm: 275 })
  await open().fall.save(day, 'Ski', 213, { headFirst: true })
  assert.deepEqual(await open().points.list('', day), [{ name: 'Ski', ms: 920, details: { cm: 258 } }])
  assert.deepEqual(await open().fall.list('', day), [{ name: 'Ski', ms: 213, details: { headFirst: true } }])
  assert.deepEqual(await open().jump.list('', day), [])
})

test('Two cold functions cannot redeem one ticket twice or lose historical rows', async (t) => {
  const open = store()
  let time = Date.now()
  const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Oslo' }).format(time)
  await open().race.save(day, 'Før', 9000)
  async function instance() {
    const handler = createHandler({ storage: open(), now: () => time })
    const server = createServer(handler)
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    t.after(() => server.close())
    return 'http://127.0.0.1:' + server.address().port + '/api/'
  }
  const a = await instance(),
    b = await instance()
  const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + 'd'.repeat(64) }
  const body = JSON.stringify({ name: 'Etter', inputs: [], start: 0 })
  const send = (path) => fetch(path, { method: 'POST', headers, body })
  headers['X-Run-Ticket'] = (await (await send(a + 'ticket')).json()).ticket
  time += 20000
  const responses = await Promise.all([send(a + 'scores'), send(b + 'scores')])
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409])
  assert.deepEqual(
    (await (await fetch(b + 'scores')).json()).scores.map((r) => r.name),
    ['Etter', 'Før'],
  )
})

test('Komprimerte svar beholder versjonskontrollen ved samtidig oppdatering', async () => {
  const open = store()
  const a = open().vault
  const b = open().vault
  await a.update('large', () => ['x'.repeat(1600)])
  await Promise.all([
    a.update('large', (rows) => [...rows, 'run']),
    b.update('large', (rows) => [...rows, 'fall']),
  ])
  assert.deepEqual((await a.read('large')).slice(1).sort(), ['fall', 'run'])
})

test('New season isolates historical and verified ranks while retaining names and challenge links', async (t) => {
  const open = store()
  const attemptNow = gameClock()
  const site = async (season) => {
    const server = createServer(createHandler({ storage: open(), season, attemptNow }))
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    t.after(() => server.close())
    return 'http://127.0.0.1:' + server.address().port + '/api/'
  }
  const old = await site('')
  const fresh = await site('launch')
  const body = JSON.stringify({ name: 'Prøve', start: 0, inputs: [] })
  const options = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }
  const ranks = async (base) => (await (await fetch(base + 'scores?period=all')).json()).scores
  await open().race.save('2025-01-01', 'Eldre', 6400)
  await open().race.remember(6400)
  assert.equal((await gameFetch(old + 'scores', options)).status, 200)
  const original = await ranks(old)
  assert.equal(original.length, 2)
  assert.deepEqual(await ranks(fresh), [])
  assert.equal(
    (
      await fetch(fresh + 'ticket', {
        ...options,
        headers: { ...options.headers, Authorization: 'Bearer ' + 'b'.repeat(64) },
      })
    ).status,
    409,
  )
  assert.equal((await gameFetch(fresh + 'scores', options)).status, 200)
  assert.equal((await ranks(fresh)).length, 1)
  assert.deepEqual(await ranks(old), original)
  assert.ok(await open().race.known(6400))
})

test('Alle fjell samler gjeldende sesong og regelsett før rangering og respekterer moderering', async (t) => {
  const open = store()
  const storage = open()
  const handler = createHandler({ storage, season: 'winter', now: () => Date.parse('2026-12-17T12:00Z') })
  const server = createServer(handler)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
    handler.close()
  })
  const url = 'http://127.0.0.1:' + server.address().port + '/api/scores?'
  const query = 'sport=tur&scope=all&period='
  const read = async (period) => {
    const res = await fetch(url + query + period)
    assert.equal(res.status, 200)
    return res.json()
  }
  const row = (name, ms, jumpCm, day = '2026-12-17', status = 'live') => ({
    name,
    ms,
    jumpCm,
    day,
    status,
    owner: 'private',
    details: { secret: true },
  })
  const prefix = 'seasons/winter/boards/'
  const first = prefix + 'tur5-123456'
  await storage.vault.update(first, () => [
    row('Pia', 100, 220),
    row('Bo', 150, 0, '2026-12-14'),
    row('Lea', 170, 20, '2026-12-13'),
    row('Hidden', 300, 500, undefined, 'hidden'),
    row('Pending', 301, 510, undefined, 'pending'),
  ])
  await storage.vault.update(prefix + 'tur5-654321', () => [row('PIA', 120, 180)])
  for (const key of ['boards/tur5-123456', prefix + 'tur5-1234567', prefix + 'tur-123456', prefix + 'tur3-123456', prefix + 'tur4-123456'])
    await storage.vault.update(key, () => [row('Wrong', 999, 999)])
  const pia = { name: 'PIA', ms: 120, seed: 654321 }
  assert.deepEqual(await read('day'), { players: 1, playersToday: 1, scores: [pia] })
  assert.deepEqual(await read('week'), {
    players: 2,
    playersToday: 1,
    scores: [{ name: 'Bo', ms: 150, seed: 123456 }, pia],
  })
  assert.deepEqual((await read('week&scoring=distance')).scores, [{ name: 'Pia', ms: 220, seed: 123456 }])
  assert.equal((await read('all')).players, 3)
  await open().vault.update(first, (rows) =>
    rows.map((r) => (r.name === 'Bo' ? { ...r, status: 'hidden' } : r)),
  )
  assert.deepEqual((await read('week')).scores, [pia])
  await open().vault.update(prefix + 'tur5-111111', () =>
    Array.from({ length: 101 }, (_, i) => row('N' + i, i + 1, 10)),
  )
  const result = await read('week')
  assert.equal(result.scores.length, 100)
  assert.equal(result.players, 102)
  assert.equal(result.playersToday, 102)
  assert.deepEqual(result.scores[0], pia)
  for (const invalid of ['sport=race&scope=all', query + 'day&scoring=fall', 'sport=tur&scope=bad'])
    assert.equal((await fetch(url + invalid)).status, 400)
  assert.equal((await fetch(url + query + 'week', { method: 'POST' })).status, 400)
})
