import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRun, step, HZ, MAX_TICKS } from '../src/krasj/physics.js'
import { dailyGoal } from '../src/goals.js'
import { adminKey, courseBoard, skier } from './course-board.mjs'

const path = 'scores?sport=krasj'
const inputs = [[0, 1], [50, 17], [51, 1], [100, 0]]
function play() {
  const run = createRun()
  let i = 0, mask = 0
  while (!run.done && run.tick < MAX_TICKS) {
    if (inputs[i]?.[0] === run.tick) mask = inputs[i++][1]
    step(run, mask)
  }
  assert.ok(run.done && run.hits && run.bestCombo && run.secondary && run.score)
  const { tick, score, hits, bestCombo, secondary } = run
  return {
    ticks: tick,
    inputs,
    details: { total: score, hits, bestCombo, secondary },
  }
}

test('Krasj joins the daily rotation after the ongoing five-mode cycle', () => {
  const days = [18, 19, 20, 21, 22, 23, 24].map((day) => dailyGoal('2026-12-' + day))
  assert.deepEqual(days, ['race', 'jump', 'tur', 'park', 'pond', 'krasj', 'race'])
})

test('Krasj derives scores, chain and secondary hits from replay and retries only once', async (t) => {
  const { issue, post, list, get, advance } = await courseBoard(t, 'krasj')
  const { ticks, details } = play()
  const ticket = await issue()
  advance(Math.ceil(1000 * ticks / HZ))
  const body = { ...skier, ticks, inputs, score: 1e9, ms: 1e9, details: { hits: 999 } }
  assert.equal((await post('scores?sport=park', body, ticket)).status, 403)
  const result = await (await post(path, body, ticket)).json()
  assert.deepEqual(result.details, details)
  assert.equal(result.ms, details.total)
  assert.equal((await post(path, body, ticket)).status, 409)
  assert.deepEqual(await (await post(path, body, { ...ticket, 'X-Run-Retry': '1' })).json(), result)
  assert.deepEqual((await get('sport=park')).scores, [])
  assert.equal((await get('stats=today')).rounds.krasj, 1)
  for (const period of ['day', 'week', 'all']) {
    assert.deepEqual((await list(period)).scores, [{ name: skier.name, ms: details.total, details }])
  }
})

test('Krasj rejects invalid masks, partial runs, late inputs and other scoring categories', async (t) => {
  const { post, submit, list } = await courseBoard(t, 'krasj')
  const run = play()
  for (const bad of [[[0, 32]], [[0, -1]], [[0, 16], [0, 0]], [[run.ticks, 0]]]) {
    assert.equal((await submit({ ...run, inputs: bad })).status, 400)
  }
  for (const ticks of [run.ticks - 1, run.ticks + 1]) {
    assert.equal((await submit({ ...run, ticks })).status, 422)
  }
  assert.equal((await post('ticket?sport=krasj', { ...skier, start: 1 })).status, 400)
  assert.equal((await post(path + '&scoring=fall', skier)).status, 400)
  assert.deepEqual((await list()).scores, [])
})

test('Krasj preserves moderated replay and grants profile progress only after verified play', async (t) => {
  const { advance, issue, post, list, proof } = await courseBoard(t, 'krasj')
  const { profile } = await (
    await post('profile', { action: 'register', name: skier.name, ...(await proof('pia@example.com')) })
  ).json()
  const run = play()
  const body = { ...skier, ...run }
  const headers = async () => ({ ...(await issue()), 'X-LH-Profile': profile.id })
  const result = await (await post(path, body, await headers())).json()
  assert.equal(result.pending, true)
  assert.deepEqual((await list()).scores, [])
  assert.deepEqual((await (await post('profile', { action: 'read' })).json()).profile.best, {})
  const login = await post('admin', { action: 'login', key: adminKey })
  const cookie = login.headers.get('set-cookie').split(';')[0]
  const admin = async (action, id) => (await post('admin', { action, id, kind: 'krasj' }, { cookie })).json()
  assert.ok((await admin('boards')).boards.includes('krasj'))
  const [row] = (await admin('list')).rows
  assert.deepEqual((await admin('replay', row.id)).inputs, run.inputs)
  const ticket = await headers()
  advance(Math.ceil(1000 * run.ticks / HZ))
  assert.equal((await (await post(path, body, ticket)).json()).progress.best.krasj, run.details.total)
})
