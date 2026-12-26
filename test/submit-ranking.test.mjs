import assert from 'node:assert/strict'
import { test } from 'node:test'
import { protection } from '../integrity.mjs'
import { TOUR_BOARD } from '../src/wild.js'

const day = '2026-12-26'
const row = (name, ms, extra = {}) => ({
  id: name,
  name,
  day,
  status: 'live',
  ms,
  ...extra,
})

async function attempt(rows, { kind = 'race', ms, jumpCm, drop = false }) {
  const key = 'boards/' + kind
  const values = new Map([[key, rows]])
  const vault = {
    read: (k) => values.get(k),
    update(k, change) {
      const next = change(values.get(k))
      values.set(k, next)
      if (drop && k === key) {
        drop = false
        throw Error('lost write acknowledgement')
      }
      return next
    },
  }
  const guard = protection({ vault }, () => Date.parse(day))
  const req = { headers: { authorization: 'Bearer ' + 'a'.repeat(64) } }
  const data = { name: 'Siri', start: 0, inputs: [], ticks: 2 }
  const sport = kind === 'race' ? 'race' : 'tur'
  const seed = sport === 'tur' ? 123456 : undefined
  req.headers['x-run-ticket'] = (await guard.issue(req, data, sport, seed)).ticket
  const submit = () =>
    guard.submit(req, data, { sport, seed, kind, day }, () => ({
      ...data,
      ms,
      jumpCm,
    }))
  return { submit, stored: () => values.get(key) }
}

test('submission counts strictly better players, retaining shared podium after lost acknowledgement', async () => {
  const { submit, stored } = await attempt(
    [
      row('Lina', 500),
      row('ＬＩＮＡ', 450, { day: '2026-12-25' }),
      row('Faster', 300, { status: 'hidden' }),
      row('Pending', 200, { status: 'pending' }),
      ...Array.from({ length: 120 }, (_, i) => row('A' + i, 600)),
    ],
    { ms: 600, drop: true },
  )
  await assert.rejects(submit, /lost write acknowledgement/)
  const result = await submit()
  assert.equal(result.rank, 2)
  assert.equal(result.podium, 2)
  assert.equal(result.improved, true)
  assert.equal(stored().filter((r) => r.name === 'Siri').length, 1)
})

test('daily distance, points, lifetime rank and archived winners remain independent', async () => {
  const old = { day: '2026-12-12' }
  const { submit, stored } = await attempt(
    [
      row('ＳＩＲＩ', 950, { ...old, jumpCm: 20 }),
      row('siri', 200, { ...old, jumpCm: 500 }),
      row('SIRI', 100, { ...old, jumpCm: 10 }),
      row('SiRi', 90, { ...old, reviewed: 1 }),
      row('siRi', 800, { jumpCm: 50 }),
      row('Ola', 900, { jumpCm: 200 }),
    ],
    { kind: TOUR_BOARD + '-123456', ms: 800, jumpCm: 100 },
  )
  const result = await submit()
  assert.equal(result.rank, 1)
  assert.equal(result.podium, undefined)
  assert.equal(result.improved, false)
  assert.equal(result.jumpImproved, true)
  assert.deepEqual(
    stored().map((r) => r.name),
    ['ＳＩＲＩ', 'siri', 'SiRi', 'siRi', 'Ola', 'Siri'],
  )
})
