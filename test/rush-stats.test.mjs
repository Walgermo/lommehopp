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

test('Starts share the waiting write, never a write already in flight', async () => {
  const gate = Promise.withResolvers()
  let stored, calls = 0
  const stats = raceStats({
    read: () => stored,
    async update(_, add) {
      const next = add(structuredClone(stored))
      if (++calls === 1) await gate.promise
      stored = next
    },
  }, () => Date.parse('2026-12-19T12:00:00Z'))
  const first = stats.start(['a'])
  await Promise.resolve()
  const waiting = Array.from({ length: 32 }, (_, i) => stats.start(['a', 'b' + i]))
  assert.equal(calls, 1)
  gate.resolve()
  await Promise.all([first, ...waiting])
  assert.equal(calls, 2)
  assert.deepEqual(await stats.read(), { today: 33, week: 33 })
})

test('A dropped batch retries once, with new starts kept outside the failed write', async () => {
  const gate = Promise.withResolvers()
  let stored, calls = 0
  const stats = raceStats({
    read: () => stored,
    async update(_, add) {
      const next = add(structuredClone(stored))
      if (++calls === 1) await gate.promise
      stored = next
    },
  }, () => Date.parse('2026-12-19T12:00:00Z'))
  const first = Array.from({ length: 32 }, (_, i) => stats.start(['a' + i, 'b' + i]))
  await Promise.resolve()
  assert.equal(calls, 1)
  const next = stats.start(['a0', 'late'])
  gate.reject(Error('dropped'))
  await Promise.all([...first, next])
  assert.equal(calls, 3)
  assert.deepEqual(await stats.read(), { today: 65, week: 65 })
})

test('An acknowledgement timeout after commit is idempotent across Oslo midnight', async () => {
  let now = Date.parse('2026-12-19T22:59:59Z')
  let stored, calls = 0
  const stats = raceStats({
    read: () => stored,
    update(_, add) {
      stored = add(stored)
      if (++calls === 1) {
        now += 2000
        throw new DOMException('Timed out', 'TimeoutError')
      }
    },
  }, () => now)
  const first = [stats.start(['a']), stats.start(['b'])]
  await Promise.resolve()
  const sunday = stats.start(['a', 'c'])
  await Promise.all([...first, sunday])
  assert.equal(calls, 3)
  assert.deepEqual(await stats.read(), { today: 2, week: 3 })
})

test('Persistent batch failure isolates rooms and only a failed rematch needs storage', async () => {
  let stored, calls = 0
  const stats = raceStats({
    read: () => stored,
    update(_, add) {
      const next = add(structuredClone(stored))
      if ([1, 2, 4].includes(++calls)) throw Error('offline')
      stored = next
    },
  }, () => Date.parse('2026-12-19T12:00:00Z'))
  const outcomes = await Promise.allSettled(['a', 'b', 'c'].map(id => stats.start([id])))
  assert.deepEqual(outcomes.map(o => o.status), ['fulfilled', 'rejected', 'fulfilled'])
  assert.equal(calls, 5)
  assert.deepEqual(await stats.read(), { today: 2, week: 2 })
  await Promise.all(['a', 'b', 'c'].map(id => stats.start([id])))
  assert.equal(calls, 6)
  assert.deepEqual(await stats.read(), { today: 3, week: 3 })
})

test('Repeated outages suppress shared attempts until storage recovers', async () => {
  let now = Date.parse('2026-12-19T12:00:00Z')
  let stored, calls = 0, offline = true
  const stats = raceStats({
    read: () => stored,
    update(_, add) {
      calls++
      if (offline) throw Error('offline')
      stored = add(stored)
    },
  }, () => now)
  const burst = n => Promise.allSettled(Array.from({ length: n }, (_, i) => stats.start(['a' + i])))
  assert.ok((await burst(64)).every(o => o.status === 'rejected'))
  assert.equal(calls, 66)
  now += 4000
  assert.ok((await burst(32)).every(o => o.status === 'rejected'))
  assert.equal(calls, 98)
  now += 5000
  offline = false
  assert.ok((await burst(64)).every(o => o.status === 'fulfilled'))
  assert.equal(calls, 100)
  assert.deepEqual(await stats.read(), { today: 64, week: 64 })
})

test('Queued starts preserve Oslo day order and reset at Monday midnight', async () => {
  let now = Date.parse('2026-12-19T22:59:59Z')
  let stored
  const writes = []
  const stats = raceStats({
    read: () => stored,
    update(_, add) {
      stored = add(stored)
      writes.push(Object.values(stored.players).sort())
    },
  }, () => now)
  const saturday = stats.start(['a'])
  now += 2000
  const sunday = [stats.start(['b']), stats.start(['c'])]
  now += 86400000
  await Promise.all([saturday, ...sunday, stats.start(['d'])])
  assert.deepEqual(writes, [
    ['2026-12-19'],
    ['2026-12-19', '2026-12-20', '2026-12-20'],
    ['2026-12-21'],
  ])
  assert.deepEqual(await stats.read(), { today: 1, week: 1 })
})
