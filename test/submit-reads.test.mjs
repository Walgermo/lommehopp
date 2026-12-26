import assert from 'node:assert/strict'
import { test } from 'node:test'
import { protection } from '../integrity.mjs'

const day = '2026-12-26'
async function submit(kind, { season = '', conflict = false } = {}) {
  const key = (season ? 'seasons/' + season + '/' : '') + 'boards/' + kind
  const values = new Map()
  const reads = []
  const vault = {
    read(k) {
      if (k === key) reads.push('snapshot')
      return values.get(k)
    },
    update(k, change) {
      if (k === key) {
        reads.push('atomic')
        if (conflict) {
          // Simulate losing a conditional write to another player.
          change(values.get(k))
          values.set(k, [{ id: 'other', name: 'Ola', status: 'live', day, ms: 900 }])
          reads.push('retry')
        }
      }
      const next = change(values.get(k))
      values.set(k, next)
      return next
    },
  }
  const guard = protection({ vault }, () => Date.parse(day), undefined, season)
  const board = {
    history() {
      reads.push('history')
      return [[day, 'Liv', 100]]
    },
  }
  const req = { headers: { authorization: 'Bearer ' + 'a'.repeat(64) } }
  const data = { name: 'Siri', start: 0, inputs: [], ticks: 2 }
  const sport = kind.startsWith('tur') ? 'tur' : kind
  const seed = sport === 'tur' ? 123456 : undefined
  req.headers['x-run-ticket'] = (await guard.issue(req, data, sport, seed)).ticket
  const result = await guard.submit(req, data, { sport, seed, kind, board, day }, () => ({
    ...data,
    ms: 500,
  }))
  return {
    reads,
    rank: result.rank,
    names: values
      .get(key)
      .map((r) => r.name)
      .sort(),
  }
}

test('missing signed-only boards start empty with just the atomic read', async () => {
  for (const [kind, season] of [['park'], ['tur5-123456'], ['race', 'winter']]) {
    assert.deepEqual(await submit(kind, { season }), { reads: ['atomic'], rank: 1, names: ['Siri'] })
  }
})

test('a concurrent winner still outranks the run after a conditional write retry', async () => {
  assert.deepEqual(await submit('tur5-123456', { conflict: true }), {
    reads: ['atomic', 'retry'],
    rank: 2,
    names: ['Ola', 'Siri'],
  })
})

test('legacy race results import once and yield to a concurrently created board', async () => {
  assert.deepEqual(await submit('race'), {
    reads: ['snapshot', 'history', 'atomic'],
    rank: 2,
    names: ['Liv', 'Siri'],
  })
  assert.deepEqual(await submit('race', { conflict: true }), {
    reads: ['snapshot', 'history', 'atomic', 'retry'],
    rank: 1,
    names: ['Ola', 'Siri'],
  })
})
