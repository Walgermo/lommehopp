import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { createApp } from '../server.mjs'
import { testInbox } from '../tools/test-inbox.mjs'

export const adminKey = 'course-test'
export const skier = { name: 'Pia', model: 'modern', start: 0 }

export async function courseBoard(t, sport) {
  let now = Date.parse('2026-12-16T12:00Z')
  const { auth, proof } = testInbox()
  const server = createApp({
    auth,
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
  const list = (period = 'day') => get('sport=' + sport + '&period=' + period)
  const post = (path, data, headers) =>
    fetch(base + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + 'c'.repeat(64), ...headers },
      body: JSON.stringify(data),
    })
  async function issue(player = skier) {
    const res = await post('ticket?sport=' + sport, player)
    assert.equal(res.status, 200)
    return { 'X-Run-Ticket': (await res.json()).ticket }
  }
  async function submit(run, player = skier) {
    const headers = await issue(player)
    advance(30000)
    return post('scores?sport=' + sport, { ...player, ticks: run.ticks, inputs: run.inputs }, headers)
  }
  return { proof, advance, get, list, post, issue, submit }
}
