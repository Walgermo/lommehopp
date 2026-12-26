import assert from 'node:assert/strict'
import { test } from 'node:test'
import { protection } from '../integrity.mjs'
import { TOUR_BOARD } from '../src/wild.js'

const day = '2026-12-26'
const live = (name) => ({ day, name, status: 'live', ms: 900, jumpCm: 30, log: 'private' })
function reader(vault, now = Date.now) {
  const guard = protection({ vault }, now)
  return (distance = false) => guard.list(TOUR_BOARD, null, '', day, distance)
}

test('16 cold combined rankings share versioned reads, but not their returned scores', async () => {
  let reads = 0, active = 0, peak = 0, lists = 0
  const list = reader({
    async *keys() {
      lists++
      yield { key: 'invalid', version: 'v1' }
      for (let seed = 100000; seed < 100024; seed++) yield { key: String(seed), version: 'v1' }
    },
    async read(key) {
      reads++
      peak = Math.max(peak, ++active)
      await new Promise(resolve => setImmediate(resolve))
      active--
      return [live(key), { ...live('Hidden'), status: 'hidden' }]
    },
  })
  const results = await Promise.all(Array.from({ length: 16 }, (_, i) => list(i % 2 === 1)))
  assert.equal(lists, 16)
  assert.equal(reads, 24)
  assert.equal(peak, 6)
  for (const [i, result] of results.entries()) {
    assert.equal(result.players, 24)
    assert.equal(result.scores[0].ms, i % 2 ? 30 : 900)
    assert.ok(result.scores.every(s => s.name !== 'Hidden' && !('log' in s)))
  }
  results[0].scores[0].name = 'changed'
  assert.notEqual(results[2].scores[0].name, 'changed')
  assert.deepEqual(await list(), results[2])
  assert.equal(reads, 24)
})

for (const cause of ['new version', 'stalled read']) {
  test('late reply cannot displace the replacement after a ' + cause, async () => {
    let version = 'a', now = 0, reads = 0
    const gate = Promise.withResolvers()
    const list = reader({
      async *keys() { yield { key: '123456', version } },
      async read() { return ++reads === 1 ? gate.promise : [live('New')] },
    }, () => now)
    const first = list()
    await new Promise(resolve => setImmediate(resolve))
    if (cause === 'new version') version = 'b'
    else now += 2001
    assert.equal((await list()).scores[0].name, 'New')
    gate.resolve([live('Old')])
    assert.equal((await first).scores[0].name, 'Old')
    assert.equal((await list()).scores[0].name, 'New')
    assert.equal(reads, 2)
  })
}

test('a dropped read or missing board can retry and unversioned reads stay independent', async () => {
  let reads = 0, version = 'a'
  const list = reader({
    async *keys() { yield { key: '123456', version } },
    async read() {
      const n = ++reads
      await new Promise(resolve => setImmediate(resolve))
      if (n === 1) throw Error('offline')
      return n === 2 ? null : [live(String(n))]
    },
  })
  await Promise.all([assert.rejects(list(), /offline/), assert.rejects(list(), /offline/)])
  assert.equal(reads, 1)
  assert.equal((await list()).players, 0)
  assert.equal((await list()).scores[0].name, '3')
  version = undefined
  const [a, b] = await Promise.all([list(), list()])
  assert.notEqual(a.scores[0].name, b.scores[0].name)
  assert.equal(reads, 5)
})
