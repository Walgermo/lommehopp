import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { test } from 'node:test'
import { createApp } from '../server.mjs'
import { createRun, step, HZ } from '../src/park/physics.js'

const adminKey = 'park-test'
const skier = { name: 'Pia', model: 'modern', start: 0 }

function play(jumps, trick = (r) => (r.flight < 1 ? 2 : 0)) {
  const run = createRun()
  const inputs = []
  let previous = 0
  while (!run.done && run.tick < HZ * 60) {
    const mask = run.results.length < jumps && run.air ? trick(run) : 0
    if (mask !== previous) inputs.push([run.tick, mask])
    previous = mask
    step(run, mask)
  }
  assert.ok(run.done)
  return { inputs, ticks: run.tick, score: run.score, results: run.results }
}
const straight = play(0)
const tricks = play(3)

async function fixture(t) {
  let now = Date.parse('2026-12-16T12:00Z')
  const server = createApp({
    dbPath: ':memory:',
    adminHash: createHash('sha256').update(adminKey).digest('hex'),
    now: () => now,
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const base = 'http://127.0.0.1:' + server.address().port + '/api/'
  const advance = (ms) => (now += ms)
  const get = async (query) => (await fetch(base + 'scores?' + query)).json()
  const list = (period = 'day') => get('sport=park&period=' + period)
  const post = (path, data, headers) =>
    fetch(base + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + 'c'.repeat(64), ...headers },
      body: JSON.stringify(data),
    })
  async function issue(player = skier) {
    const res = await post('ticket?sport=park', player)
    assert.equal(res.status, 200)
    return { 'X-Run-Ticket': (await res.json()).ticket }
  }
  async function submit(run, player = skier) {
    const headers = await issue(player)
    advance(30000)
    return post('scores?sport=park', { ...player, ticks: run.ticks, inputs: run.inputs }, headers)
  }
  return { base, advance, get, list, post, issue, submit }
}

test('Triksparken awards the same rank to tied players and keeps names in stable order', async (t) => {
  const { list, submit } = await fixture(t)
  for (const name of ['Pia', 'Ada']) {
    const result = await (await submit(tricks, { ...skier, name })).json()
    assert.equal(result.rank, 1)
  }
  assert.equal((await (await submit(play(1), { ...skier, name: 'Ben' })).json()).rank, 3)
  assert.deepEqual(
    (await list('all')).scores.map((row) => row.name),
    ['Ada', 'Pia', 'Ben'],
  )
})

test('Triksparken replays controls, ignores claimed points and archives each completed ticket once', async (t) => {
  const { advance, get, list, post, issue, submit } = await fixture(t)
  const ticket = await issue()
  advance(30000)
  const body = { ...skier, ...tricks, ms: 999999, score: 999999, results: [], details: { total: 999999 } }
  assert.equal((await post('scores', body, ticket)).status, 403)
  const path = 'scores?sport=park'
  const result = await (await post(path, body, ticket)).json()
  assert.ok(tricks.score > 0)
  const row = {
    name: skier.name,
    ms: tricks.score,
    details: { total: tricks.score, results: tricks.results },
  }
  assert.deepEqual(result, { ...row, improved: true, rank: 1, podium: 1 })
  assert.equal((await post(path, body, ticket)).status, 409)
  const retry = { ...ticket, 'X-Run-Retry': '1' }
  assert.deepEqual(await (await post(path, body, retry)).json(), result)
  assert.equal((await post(path, { ...body, inputs: [] }, retry)).status, 409)
  const second = await (await submit(straight)).json()
  assert.equal(second.ms, 0)
  assert.equal(second.improved, false)
  assert.deepEqual(await list(), { playersToday: 1, scores: [row] })
  const stats = await get('stats=today')
  assert.equal(stats.rounds.park, 2)
  assert.equal(stats.players, 1)
  assert.deepEqual((await get('sport=race')).scores, [])
})

test('Triksparken rejects malformed masks, out-of-order controls, partial runs and mixed competitions', async (t) => {
  const { submit, list, post } = await fixture(t)
  for (const inputs of [
    [[0, 32]],
    [[0, -1]],
    [[0, 1.5]],
    [
      [1, 1],
      [1, 0],
    ],
    [
      [2, 2],
      [0, 0],
    ],
    [[tricks.ticks, 0]],
  ])
    assert.equal((await submit({ ...tricks, inputs })).status, 400)
  for (const offset of [-1, 1])
    assert.equal((await submit({ ...tricks, ticks: tricks.ticks + offset })).status, 422)
  assert.equal((await post('ticket?sport=park', { ...skier, start: 1 })).status, 400)
  assert.equal((await post('scores?sport=park&scoring=fall', skier)).status, 400)
  assert.equal((await post('challenge?sport=park', skier)).status, 400)
  assert.deepEqual((await list()).scores, [])
})

test('Triksparken keeps the best 100 per Oslo day, week and all time', async (t) => {
  const { submit, advance, list } = await fixture(t)
  assert.equal((await submit(tricks)).status, 200)
  advance(86400000)
  assert.equal((await submit(straight)).status, 200)
  const one = play(1)
  for (let i = 0; i < 100; i++) assert.equal((await submit(one, { ...skier, name: 'Guest' + i })).status, 200)
  for (const period of ['day', 'week', 'all']) {
    const { scores, playersToday } = await list(period)
    assert.equal(playersToday, 101)
    assert.equal(scores.length, 100)
    assert.equal(scores[0].ms, period === 'day' ? one.score : tricks.score)
    assert.equal(scores.at(-1).ms, one.score)
  }
  advance(4 * 86400000)
  assert.deepEqual((await list('week')).scores, [])
  assert.equal((await list('all')).scores[0].ms, tricks.score)
})

test('Triksparken flags runs faster than wall time and keeps the replay for review', async (t) => {
  const { post, issue, list, advance } = await fixture(t)
  const ticket = await issue()
  advance(11000)
  const result = await (await post('scores?sport=park', { ...skier, ...tricks }, ticket)).json()
  assert.equal(result.pending, true)
  assert.deepEqual((await list()).scores, [])
  const login = await post('admin', { action: 'login', key: adminKey })
  const cookie = login.headers.get('set-cookie').split(';')[0]
  const admin = async (action, id) => (await post('admin', { action, id, kind: 'park' }, { cookie })).json()
  assert.ok((await admin('boards')).boards.includes('park'))
  const [row] = (await admin('list')).rows
  assert.deepEqual((await admin('replay', row.id)).inputs, tricks.inputs)
  await admin('approve', row.id)
  assert.equal((await list()).scores[0].ms, tricks.score)
})

test('Server replay credits a left and a right rotation on the same jump', async (t) => {
  const { submit } = await fixture(t)
  const run = play(1, (r) => r.flight < 0.45 ? 4 : r.flight < 0.9 ? 8 : 0)
  const response = await submit(run)
  assert.equal(response.status, 200)
  const result = await response.json()
  assert.equal(result.ms, 438)
  assert.deepEqual(result.details.results, run.results)
})
