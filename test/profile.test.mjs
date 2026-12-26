import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { sqliteVault } from '../vault.mjs'
import { once } from 'node:events'
import { award, profileStore } from '../profiles.mjs'
import { colorsFor, dailyGoal } from '../src/goals.js'
import { starter } from '../src/wardrobe.js'
import { createRun, step } from '../src/park/physics.js'
import { createApp } from '../server.mjs'
import { testInbox } from '../tools/test-inbox.mjs'

async function fixture(t, profiles) {
  let now = Date.parse('2026-12-17T12:00Z')
  const { auth, proof } = testInbox()
  const server = createApp({ auth, dbPath: ':memory:', profiles, now: () => now })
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
  return { post, play, proof }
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
  const { post, play, proof } = await fixture(t)
  const code = () => proof('storm@example.com')
  const profile = (action, data = {}, headers) => post('profile', { action, ...data }, headers)
  assert.equal((await profile('read', {}, { Authorization: '' })).status, 401)
  const { profile: p } = await profile('register', {
    ...(await code()),
    name: 'Storm',
    best: { race: 1 },
    days: 6,
  })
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
  assert.equal((await profile('delete', { id, ...(await code()) })).profile, null)
  assert.equal((await profile('read')).status, 404)
  const fresh = await profile('register', { ...(await code()), name: 'Storm' })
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

test('Registration rejects client verification claims, stolen codes for another address and OTP reuse', async (t) => {
  const { post, proof } = await fixture(t)
  const body = { action: 'register', name: 'Storm', emailVerified: true, authId: 'spoofed' }
  assert.equal((await post('profile', body)).status, 403)
  const code = await proof('test@example.com')
  assert.equal((await post('profile', { ...body, ...code, email: 'other@example.com' })).status, 403)
  assert.equal((await post('profile', { action: 'read' })).status, 404)
  const { profile } = await post('profile', { ...body, ...code })
  assert.equal(profile.emailVerified, true)
  for (const field of ['email', 'token', 'authId']) assert.ok(!(field in profile))
  const other = { Authorization: 'Bearer ' + 'd'.repeat(64) }
  assert.equal((await post('profile', { ...body, ...code }, other)).status, 403)
  const remove = { action: 'delete', id: profile.id }
  assert.equal((await post('profile', remove)).status, 403)
  assert.equal((await post('profile', { ...remove, ...(await proof('other@example.com')) })).status, 403)
  assert.equal((await post('profile', { action: 'read' })).profile.id, profile.id)
})

test('Legacy profiles keep records and gear and must verify once before joining Fjordrush', async (t) => {
  let old = {
    id: 'original',
    name: 'Storm',
    version: 3,
    days: 2,
    best: { park: 32 },
    wardrobe: { slots: [] },
  }
  const original = structuredClone(old)
  const { post, proof } = await fixture(t, { read: () => old, update: (_, fn) => (old = fn(old)) })
  const join = { action: 'rush', challenge: '1'.repeat(48), emailVerified: true }
  assert.equal((await post('profile', join)).status, 403)
  const link = { action: 'verify', id: old.id }
  assert.equal((await post('profile', link)).status, 403)
  const { profile } = await post('profile', { ...link, ...(await proof('old@example.com')) })
  assert.deepEqual(profile, { ...original, emailVerified: true })
  assert.equal((await post('profile', join)).status, 200)
  assert.equal((await post('profile', { ...link, ...(await proof('other@example.com')) })).status, 409)
})

test('Email attempts are limited independently of existing profile reads', async (t) => {
  const { post } = await fixture(t)
  const action = { action: 'sendCode', email: 'test@example.com' }
  for (let i = 0; i < 4; i++) assert.deepEqual(await post('profile', action), { status: 200, ok: true })
  assert.equal((await post('profile', action)).status, 429)
  assert.equal((await post('profile', { action: 'read' })).status, 404)
})

test('Email sign-in restores the same profile, rankings and Fjordrush access on a new device', async (t) => {
  const { post, play, proof } = await fixture(t)
  const code = () => proof('storm@example.com')
  const register = async () => post('profile', { action: 'register', name: 'Storm', ...(await code()) })
  const { profile } = await register()
  const saved = await play(profile.id)
  const bearer = (key) => ({ Authorization: 'Bearer ' + key })
  const guest = bearer('f'.repeat(64))
  const login = (data) => post('profile', { action: 'login', ...data }, guest)
  const otp = await code()
  assert.equal((await login({ ...otp, token: '00000000', authId: profile.id })).status, 403)
  assert.equal((await login(await proof('unknown@example.com'))).status, 404)
  assert.equal((await post('profile', { action: 'read' }, guest)).status, 404)
  const result = await login(otp)
  assert.equal(result.status, 200)
  assert.equal((await login(otp)).status, 403)
  assert.equal(result.profile.id, profile.id)
  assert.equal(result.profile.best.park, saved.ms)
  assert.equal(result.profile.emailVerified, true)
  const recovered = bearer(result.key)
  const read = (headers) => post('profile', { action: 'read' }, headers)
  const restored = await read(recovered)
  assert.deepEqual(restored.profile, result.profile)
  for (const field of ['email', 'token', 'authId', 'scoreOwner']) assert.ok(!(field in restored.profile))
  const tampered = result.key.slice(0, -1) + (result.key.endsWith('0') ? '1' : '0')
  assert.equal((await read(bearer(tampered))).status, 401)
  const ticket = (headers) => post('ticket', { name: 'Storm', start: 0, restore: true }, headers)
  assert.equal((await ticket(guest)).status, 403)
  assert.equal((await ticket(recovered)).status, 200)
  assert.equal((await post('profile', { action: 'rush', challenge: '2'.repeat(48) }, recovered)).status, 200)
  const remove = { action: 'delete', id: profile.id, ...(await code()) }
  assert.equal((await post('profile', remove, recovered)).status, 200)
  assert.notEqual((await register()).profile.id, profile.id)
  assert.equal((await read(recovered)).status, 404)
})

test('Hosted profile lookup uses the verified Auth ID and reattaches it to stored JSON', async (t) => {
  const store = profileStore(null, 'https://auth.invalid', 'test-only')
  const authId = '11223344-1111-2222-3333-123456789abc'
  const owner = 'a'.repeat(64)
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://auth.invalid/rest/v1/lommehopp_profiles?auth_user_id=eq.' + authId)
    assert.equal(options.method, 'GET')
    return Response.json([{ owner, profile: { name: 'Storm' }, auth_user_id: authId }])
  })
  const row = await store.byAuth(authId)
  assert.equal(row.owner, owner)
  assert.equal(row.profile.authId, authId)
})

test('An older verified profile only links a reserved leaderboard name with the original key', async (t) => {
  let owner, profile
  const store = {
    read: (key) => (key === owner ? profile : undefined),
    update(key, change) {
      owner ??= key
      assert.equal(key, owner)
      profile = change(profile)
      return profile
    },
    byAuth: (authId) => (profile.authId === authId ? { owner, profile } : undefined),
  }
  const { post, play, proof } = await fixture(t, store)
  const code = () => proof('legacy@example.com')
  await post('profile', { action: 'register', name: 'Storm', ...(await code()) })
  await play(profile.id)
  delete profile.scoreOwner
  const restore = async (restoreName = true) => {
    const result = await post(
      'profile',
      { action: 'login', ...(await code()) },
      { Authorization: 'Bearer ' + 'a'.repeat(64) },
    )
    assert.equal(result.profile.id, profile.id)
    assert.deepEqual(result.profile.best, profile.best)
    return post(
      'ticket',
      { name: 'Storm', start: 0, restore: restoreName },
      { Authorization: 'Bearer ' + result.key },
    )
  }
  assert.equal((await restore()).status, 403)
  const conflict = await restore(false)
  assert.equal(conflict.status, 409)
  assert.match(conflict.error, /opprinnelige spillerkoden/)
  assert.equal((await post('profile', { action: 'read' })).status, 200)
  assert.equal((await restore()).status, 200)
})

test('local auth lookup indexes existing profiles and follows replacements and deletion', async (t) => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const vault = sqliteVault(db)
  const profiles = profileStore(vault)
  vault.update('boards/a', () => ({ authId: 'abc' }))
  await profiles.update('b', () => ({ authId: 'abc' }))
  await profiles.update('a', () => ({ authId: 'abc', name: 'First' }))
  await profiles.update('c', () => ({ authId: ['abc'] }))
  const store = profileStore(sqliteVault(db))
  assert.deepEqual(await store.byAuth('abc'), { owner: 'a', profile: { authId: 'abc', name: 'First' } })
  assert.equal(await store.byAuth('ABC'), undefined)
  assert.equal(await store.byAuth('["abc"]'), undefined)
  await store.update('a', () => ({ authId: 'new' }))
  assert.equal((await store.byAuth('abc')).owner, 'b')
  assert.equal((await store.byAuth('new')).owner, 'a')
  await store.update('b', () => null)
  assert.equal(await store.byAuth('abc'), undefined)
  await store.update('d', () => ({ authId: 'abc' }))
  assert.equal((await profileStore(sqliteVault(db)).byAuth('abc')).owner, 'd')
})
