import assert from 'node:assert/strict'
import { test } from 'node:test'
import { protection } from '../integrity.mjs'

test('public rankings break ties at the cutoff by normalized UTF-8 name and count all players today', async () => {
  const day = '2026-12-26'
  const row = (name, ms) => ({ day, status: 'live', name, ms })
  const rows = [
    ...Array.from({ length: 98 }, (_, i) => row('P' + i, 200 + i)),
    // UTF-16 string comparison puts the supplementary letter before the Hangul one.
    row('𐐨', 100),
    row('한', 100),
    row('Siri', 5),
    { ...row('ＳＩＲＩ', 100), day: '2026-12-25', details: { run: 1 } },
    { ...row('siri', 100), details: { run: 2 } },
    { ...row('Hidden', 999), status: 'hidden' },
  ]
  const guard = protection({ vault: { read: async () => rows } }, Date.now)
  const { playersToday, scores } = await guard.list('points', null, '', day)
  assert.equal(playersToday, 101)
  assert.equal(scores.length, 100)
  assert.deepEqual(scores.slice(-2), [
    { name: 'ＳＩＲＩ', ms: 100, details: { run: 1 } },
    { name: '한', ms: 100, details: undefined },
  ])
})

test('distance counts only positive jumps even if a prior day holds the personal best', async () => {
  const day = '2026-12-26'
  const rows = [
    { day: '2026-12-25', status: 'live', name: 'Lina', jumpCm: 90 },
    { day, status: 'live', name: 'lina', jumpCm: 30 },
    { day, status: 'live', name: 'Jens', jumpCm: 0 },
    { day, status: 'live', name: 'Ola' },
  ]
  const guard = protection({ vault: { read: async () => rows } }, Date.now)
  assert.deepEqual(await guard.list('tur5-123456', null, '', day, true), {
    playersToday: 1,
    scores: [{ name: 'Lina', ms: 90, details: undefined }],
  })
})
