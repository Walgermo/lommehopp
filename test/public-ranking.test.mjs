import assert from 'node:assert/strict'
import { test } from 'node:test'
import { protection } from '../integrity.mjs'
import { TOUR_BOARD } from '../src/wild.js'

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

// Independent reference: sort every eligible attempt before deduplication.
// Stable sort keeps the first matching run (and its details) on equal scores.
function fullRanking(rows, kind, from, to, distance) {
  const combined = kind === TOUR_BOARD
  const score = (row) => (distance ? row.jumpCm : row.ms)
  const key = (row) => row.name.normalize('NFKC').toLowerCase()
  const eligible = rows.filter(
    (r) => r.status === 'live' && r.day >= from && r.day <= to && (!distance || r.jumpCm > 0),
  )
  const playersToday = new Set(eligible.filter((row) => row.day === to).map(key)).size
  eligible.sort(
    (a, b) =>
      (kind === 'race' ? 1 : -1) * (score(a) - score(b)) ||
      Buffer.compare(Buffer.from(key(a)), Buffer.from(key(b))),
  )
  const seen = new Set()
  const scores = []
  for (const row of eligible) {
    if (seen.has(key(row))) continue
    seen.add(key(row))
    if (scores.length < 100)
      scores.push({
        name: row.name,
        ms: score(row),
        details: combined ? undefined : row.details,
        ...(combined && { seed: row.seed }),
      })
  }
  return { scores, playersToday, ...(combined && { players: seen.size }) }
}

test('public standings match a full sort across periods, disciplines and two mountain boards', async () => {
  let state = 42141
  function random(n) {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0
    return Math.floor((state * n) / 2 ** 32)
  }
  const to = '2026-12-26'
  const week = '2026-12-21'
  const names = ['Ø', 'Å', 'Å', 'A', 'a', '𝑨', '𐐨', '한']
  const mountain = TOUR_BOARD + '-123456'
  for (let i = 0; i < 36; i++) {
    const size = [0, 99, 100, 101, 1024, 2048][i % 6]
    const rows = Array.from({ length: size }, (_, j) => ({
      name: i < 6 ? 'P' + j : names[random(names.length)] + random(180),
      status: i < 6 ? 'live' : ['pending', 'hidden', 'live', 'live', 'live'][random(5)],
      day: i < 6 ? to : '2026-12-2' + random(8),
      ms: i < 6 ? 100 : 1 + random(17),
      jumpCm: i < 6 ? 200 : random(14) - 2,
      details: { run: j, challenge: 'card' + j },
      seed: j < size / 2 ? 123456 : 654321,
      log: 'private',
    }))
    const vault = {
      async *keys() {
        yield { key: '123456', version: 'a' }
        yield { key: '654321', version: 'b' }
      },
      async read(path) {
        if (path.endsWith(mountain)) return rows.filter((r) => r.seed === 123456)
        if (path.endsWith('-654321')) return rows.filter((r) => r.seed === 654321)
        return rows
      },
    }
    const guard = protection({ vault }, Date.now)
    for (const from of [to, week, '']) {
      for (const kind of ['race', 'points', mountain, TOUR_BOARD]) {
        for (const distance of kind.startsWith(TOUR_BOARD) ? [false, true] : [false]) {
          const input = kind === mountain ? rows.filter((r) => r.seed === 123456) : rows
          const result = await guard.list(kind, null, from, to, distance)
          assert.deepEqual(
            result,
            fullRanking(input, kind, from, to, distance),
            JSON.stringify({ i, kind, from, distance }),
          )
        }
      }
    }
  }
})

test('a dropped vault read fails visibly and a retry reads the current standings', async () => {
  const day = '2026-12-26'
  let calls = 0
  const vault = {
    async read() {
      if (++calls === 2) throw Error('ECONNRESET')
      return [{ name: 'Pia', day, ms: calls, status: 'live' }]
    },
  }
  const guard = protection({ vault }, Date.now)
  const list = () => guard.list('race', null, day, day)
  assert.equal((await list()).scores[0].ms, 1)
  await assert.rejects(list(), /ECONNRESET/)
  assert.equal((await list()).scores[0].ms, 3)
})
