import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRun, step, HZ, MAX_TICKS } from '../src/pond/physics.js'
import { adminKey, courseBoard, skier } from './course-board.mjs'
import { demoMask } from './pond-demo.mjs'

const fixture = (t) => courseBoard(t, 'pond')
const path = 'scores?sport=pond'
function play(controls) {
  const run = createRun()
  const inputs = []
  let mask = 0
  while (!run.done && run.tick < MAX_TICKS) {
    const next = controls(run)
    if (next !== mask) inputs.push([run.tick, next])
    mask = next
    step(run, mask)
  }
  assert.ok(run.done)
  const { tick, score, results, hits, distance, perfect, success } = run
  return {
    inputs,
    ticks: tick,
    score,
    details: { total: score, results, hits, distance, perfect, success },
  }
}
const crossing = play(demoMask)
const splash = play(() => 1)

test('Pond guest scores come from replay and a retried ticket counts only once', async (t) => {
  const { issue, post, list, advance, get, submit } = await fixture(t)
  assert.deepEqual(await list(), { playersToday: 0, scores: [] })
  const ticket = await issue()
  advance(Math.ceil((1000 * crossing.ticks) / HZ))
  const body = { ...skier, ...crossing, score: 1e9, ms: 1e9, details: {}, results: [] }
  assert.equal((await post('scores?sport=park', body, ticket)).status, 403)
  const result = await (await post(path, body, ticket)).json()
  const row = { name: skier.name, ms: crossing.score, details: crossing.details }
  assert.deepEqual(result, { ...row, rank: 1, improved: true, podium: 1 })
  assert.equal(result.details.hits, 5)
  assert.equal(result.details.success, true)
  assert.equal((await post(path, body, ticket)).status, 409)
  const retry = { ...ticket, 'X-Run-Retry': '1' }
  assert.deepEqual(await (await post(path, body, retry)).json(), result)
  assert.equal((await post(path, { ...body, inputs: [] }, retry)).status, 409)
  const dipped = await (await submit(splash)).json()
  assert.equal(dipped.improved, false)
  assert.equal(dipped.details.success, false)
  assert.equal(dipped.ms, splash.score)
  assert.deepEqual(await list(), { playersToday: 1, scores: [row] })
  assert.deepEqual((await get('sport=park')).scores, [])
  const stats = await get('stats=today')
  assert.equal(stats.rounds.pond, 2)
  assert.equal(stats.players, 1)
})

test('Pond accepts only the four control bits and exactly one whole run', async (t) => {
  const { submit, post, list } = await fixture(t)
  const { ticks } = crossing
  for (const inputs of [
    null,
    [[0, 16]],
    [[0, -1]],
    [[0, 0.5]],
    [
      [1, 1],
      [1, 0],
    ],
    [
      [2, 1],
      [0, 0],
    ],
    [[ticks, 0]],
  ])
    assert.equal((await submit({ ticks, inputs })).status, 400)
  for (const duration of [0, 1.5, MAX_TICKS + 1])
    assert.equal((await submit({ ...crossing, ticks: duration })).status, 400)
  for (const duration of [ticks - 1, ticks + 1])
    assert.equal((await submit({ ...crossing, ticks: duration })).status, 422)
  assert.equal((await post('ticket?sport=pond', { ...skier, start: 1 })).status, 400)
  assert.equal((await post(path + '&scoring=fall', skier)).status, 400)
  assert.equal((await post('challenge?sport=pond', skier)).status, 400)
  assert.deepEqual((await list()).scores, [])
})

test('Pond top 100 gives ties shared ranks, counts every player and respects Oslo days and weeks', async (t) => {
  const { advance, submit, list } = await fixture(t)
  assert.equal((await submit(crossing)).status, 200)
  advance(86400000)
  for (let i = 0; i < 101; i++) {
    const result = await (await submit(splash, { ...skier, name: 'G' + String(i).padStart(3, '0') })).json()
    assert.equal(result.rank, 2)
  }
  for (const period of ['day', 'week', 'all']) {
    const { scores, playersToday } = await list(period)
    assert.equal(scores.length, 100)
    assert.equal(playersToday, 101)
    assert.equal(scores[0].name, period === 'day' ? 'G000' : skier.name)
    assert.equal(scores.at(-1).name, period === 'day' ? 'G099' : 'G098')
  }
  advance(4 * 86400000)
  assert.deepEqual((await list('week')).scores, [])
  assert.equal((await list('all')).scores[0].ms, crossing.score)
})

test('Pond withholds impossible times from the board and profile, keeping the replay for moderation', async (t) => {
  const { advance, issue, post, list, proof } = await fixture(t)
  const { profile } = await (
    await post('profile', {
      action: 'register',
      name: skier.name,
      ...(await proof('pia@example.com')),
    })
  ).json()
  const body = { ...skier, inputs: crossing.inputs, ticks: crossing.ticks }
  const headers = async () => ({ ...(await issue()), 'X-LH-Profile': profile.id })
  const result = await (await post(path, body, await headers())).json()
  assert.equal(result.pending, true)
  assert.deepEqual((await list()).scores, [])
  assert.deepEqual((await (await post('profile', { action: 'read' })).json()).profile.best, {})
  const login = await post('admin', { action: 'login', key: adminKey })
  const cookie = login.headers.get('set-cookie').split(';')[0]
  const admin = async (action, id) => (await post('admin', { action, id, kind: 'pond' }, { cookie })).json()
  assert.ok((await admin('boards')).boards.includes('pond'))
  const [row] = (await admin('list')).rows
  assert.deepEqual((await admin('replay', row.id)).inputs, crossing.inputs)
  await admin('approve', row.id)
  assert.equal((await list()).scores[0].ms, crossing.score)
  const ticket = await headers()
  advance(30000)
  assert.equal((await (await post(path, body, ticket)).json()).progress.best.pond, crossing.score)
})
