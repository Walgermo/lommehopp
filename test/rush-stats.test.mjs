import assert from 'node:assert/strict'
import test from 'node:test'
import { raceStats } from '../rush-stats.mjs'

test('Fjordrush counts distinct starters across rematches, Oslo midnight and the Monday reset', async () => {
  let now = Date.parse('2026-12-19T22:59:59Z')
  let stored
  const vault = {
    read: () => stored,
    update: (_, add) => { stored = add(stored) },
  }
  const stats = raceStats(vault, () => now)
  assert.deepEqual(await stats.read(), { today: 0, week: 0 })
  await stats.start(['player-one', 'player-two'])
  await stats.start(['player-two', 'player-one'])
  assert.deepEqual(await stats.read(), { today: 2, week: 2 })
  assert.ok(!JSON.stringify(stored).includes('player-'))
  now += 2000
  assert.deepEqual(await stats.read(), { today: 0, week: 2 })
  await stats.start(['player-three', 'player-one'])
  assert.deepEqual(await raceStats(vault, () => now).read(), { today: 2, week: 3 })
  now += 86400000
  assert.deepEqual(await stats.read(), { today: 0, week: 0 })
  await stats.start(['player-one', 'player-two'])
  assert.deepEqual(await stats.read(), { today: 2, week: 2 })
})

test('A late read cannot replace new race counts or keep stale counts across midnight', async () => {
  let now = Date.parse('2026-12-19T22:59:59Z')
  let stored, resolve
  const slow = new Promise(done => { resolve = done })
  const stats = raceStats({
    read: () => stored ?? slow,
    update: (_, add) => { stored = add(stored) },
  }, () => now)
  const first = stats.read()
  assert.equal(first, stats.read())
  await Promise.resolve()
  await stats.start(['one', 'two'])
  assert.deepEqual(await stats.read(), { today: 2, week: 2 })
  now += 2000
  resolve(null)
  await first
  assert.deepEqual(await stats.read(), { today: 0, week: 2 })
})

test('Repeat starts avoid storage traffic after a confirmed write and retry failures', async () => {
  let calls = 0
  const stats = raceStats({
    update() {
      if (++calls === 1) throw Error('unavailable')
    },
  }, Date.now)
  await assert.rejects(stats.start(['a', 'b']))
  await Promise.all(Array.from({ length: 12 }, () => stats.start(['b', 'a'])))
  assert.equal(calls, 2)
  await stats.start(['a', 'c'])
  assert.equal(calls, 3)
})

test('Temporary storage errors do not cause an immediate retry per viewer', async () => {
  let calls = 0, time = Date.now()
  const stats = raceStats({
    read() {
      if (++calls === 1) throw Error('offline')
      return null
    },
  }, () => time)
  await assert.rejects(stats.read(), /offline/)
  time += 4000
  await assert.rejects(stats.read(), /offline/)
  assert.equal(calls, 1)
  time += 1000
  assert.deepEqual(await stats.read(), { today: 0, week: 0 })
  assert.equal(calls, 2)
})
