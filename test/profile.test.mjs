import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { award, profileStore } from '../profiles.mjs'
import { colorsFor, dailyGoal } from '../src/goals.js'
import { starter } from '../src/wardrobe.js'
import { createRun, step } from '../src/park/physics.js'
import { createApp } from '../server.mjs'

async function fixture(t, profiles) {
  let now = Date.parse('2026-12-17T12:00Z')
  const server = createApp({ dbPath: ':memory:', profiles, now: () => now })
  t.after(() => server.close())
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const post = async (route, body, headers = {}) => {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/' + route, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + 'b'.repeat(64), ...headers },
      body: JSON.stringify(body),
    })
    return { status: response.status, ...(await response.json()) }
  }
  async function play(id, wait = 30000) {
    const player = { name: 'Storm', start: 0 }
    const { ticket } = await post('ticket?sport=park', player)
    now += wait
    const run = createRun(),
      inputs = []
    let mask = 0
    while (!run.done) {
      const next = run.air && run.flight < 1 ? 2 : 0
      if (next !== mask) inputs.push([run.tick, next])
      step(run, next)
      mask = next
    }
    const response = await post(
      'scores?sport=park',
      { ...player, inputs, ticks: run.tick, score: 999999 },
      {
        'X-Run-Ticket': ticket,
        ...(id && { 'X-LH-Profile': id }),
      },
    )
    assert.equal(response.ms, run.score)
    return response
  }
  return { post, play }
}

test('Guest runs never touch the profile store. An outage cannot reject a score.', async (t) => {
  let writes = 0
  const { play } = await fixture(t, {
    update() {
      writes++
      throw Error('offline')
    },
  })
  assert.equal((await play()).status, 200)
  assert.equal(writes, 0)
  const saved = await play('present')
  assert.equal(writes, 1)
  assert.equal(saved.status, 200)
  assert.equal(saved.syncFailed, true)
})

test('Profiles are optional, private, versioned and unlocked only by server-verified runs', async (t) => {
  const { post, play } = await fixture(t)
  const profile = (action, data = {}, headers) => post('profile', { action, ...data }, headers)
  assert.equal((await profile('read', {}, { Authorization: '' })).status, 401)
  const { profile: p } = await profile('register', { name: 'Storm', best: { race: 1 }, days: 6 })
  const { id, version } = p
  assert.deepEqual(colorsFor(p), [])
  assert.equal((await profile('read', {}, { Authorization: 'Bearer ' + 'c'.repeat(64) })).status, 404)
  assert.equal((await profile('register', { name: 'Storm' })).status, 409)
  const outfit = starter()
  outfit.colors.gloves = 8
  const change = { name: 'Storm', wardrobe: { outfit }, version, id }
  assert.equal((await profile('save', change)).status, 403)
  assert.equal((await play(id, 0)).pending, true)
  assert.deepEqual((await profile('read')).profile.best, {})
  const saved = await play(id)
  assert.ok(saved.ms > 0)
  assert.equal(saved.progress.best.park, saved.ms)
  assert.deepEqual(colorsFor(saved.progress), [8])
  const next = await profile('save', change)
  assert.equal(next.profile.wardrobe.outfit.colors.gloves, 8)
  assert.equal((await profile('save', change)).status, 409)
  assert.equal((await profile('delete', { id: 'invalid' })).status, 404)
  assert.equal((await profile('delete', { id })).profile, null)
  assert.equal((await profile('read')).status, 404)
  const fresh = await profile('register', { name: 'Storm' })
  assert.notEqual(fresh.profile.id, id)
  await play(id)
  assert.deepEqual((await profile('read')).profile.best, {})
})

test('One Oslo goal per day. Replays, pre-registration attempts and slower runs cannot farm rewards', () => {
  let p = { created: 10, id: 'test', days: 0, best: {} }
  for (const day of ['2026-12-17', '2026-12-18', '2026-12-19']) {
    const mode = dailyGoal(day)
    assert.equal(award(p, p.id, 9, day, mode, 4), p)
    p = award(p, p.id, 12, day, mode, 900)
    assert.equal(award(p, p.id, 12, day, mode, 900), p)
    assert.equal(award(p, p.id, 12, day, mode, mode === 'race' ? 901 : 899), p)
  }
  assert.equal(p.days, 3)
  assert.deepEqual(colorsFor(p), [8, 9, 10])
})

test('Incomplete Supabase configuration isolates profile failures without falling back to local accounts', async (t) => {
  const { post, play } = await fixture(t, profileStore(null, 'https://example.invalid', undefined))
  assert.equal((await post('profile', { action: 'read' })).status, 503)
  assert.equal((await play()).status, 200)
})
