import test from 'node:test'
import assert from 'node:assert/strict'
import { colorsFor, dailyGoal, disciplines } from '../src/goals.js'
import { award } from '../profiles.mjs'

const memory = new Map()
globalThis.localStorage = {
  getItem(key) {
    return memory.has(key) ? memory.get(key) : null
  },
  setItem(key, value) {
    memory.set(key, String(value))
  },
  removeItem(key) {
    memory.delete(key)
  },
}
Object.defineProperty(globalThis, 'navigator', {
  value: { sendBeacon: () => true },
  configurable: true,
})
Object.defineProperty(globalThis, 'location', {
  value: { origin: 'https://lommehopp.com' },
  configurable: true,
})

const {
  pinNext,
  readPinnedNext,
  recordFinishedRun,
  modeHref,
  modeLabel,
  weekRunCount,
} = await import('../src/habit.js')

test('Daily goals rotate through every solo discipline including pond', () => {
  const modes = new Set()
  for (let i = 0; i < 20; i++) {
    const day = '2026-01-' + String((i % 28) + 1).padStart(2, '0')
    modes.add(dailyGoal(day))
  }
  assert.deepEqual([...modes].sort(), Object.keys(disciplines).sort())
  assert.ok(modes.has('pond'))
})

test('Pond daily goals award progress like other modes', () => {
  let p = { created: 10, id: 'test', days: 0, best: {} }
  const day = '2026-06-15'
  const mode = dailyGoal(day)
  p = award(p, p.id, 12, day, mode, mode === 'race' ? 900 : 900)
  assert.equal(p.days, 1)
  assert.equal(p.last, day)
})

test('Freeride aliases map to the frikjøring route', () => {
  assert.equal(modeHref('fri'), '/?fri')
  assert.equal(modeHref('tur'), '/?fri')
  assert.equal(modeLabel('fri'), modeLabel('tur'))
})

test('Pinned next expires after 48 hours', () => {
  memory.clear()
  const pinned = pinNext({ mode: 'pond', reason: 'Én runde til' })
  assert.equal(pinned.mode, 'pond')
  assert.equal(pinned.href, '/vannsklie.html')
  assert.equal(readPinnedNext()?.mode, 'pond')
  memory.set('lh-habit-next-v1', JSON.stringify({ ...pinned, expires: Date.now() - 1 }))
  assert.equal(readPinnedNext(), null)
})

test('Finished runs pin a named next and normalize fri to tur', () => {
  memory.clear()
  const habit = recordFinishedRun('fri', { score: 1200, best: true })
  assert.equal(habit.next.mode, 'tur')
  assert.equal(habit.next.href, '/?fri')
  assert.ok(habit.next.reason)
  assert.equal(habit.log.last.mode, 'tur')
})

test('Week run count tallies finished runs, not unique days', () => {
  memory.clear()
  recordFinishedRun('race', { score: 1 })
  recordFinishedRun('race', { score: 2 })
  recordFinishedRun('pond', { score: 3 })
  assert.equal(weekRunCount(), 3)
})

test('Fjordrush trials can be played again without claiming a ranked daily result', () => {
  memory.clear()
  const { next, log } = recordFinishedRun('rush', { time: 30210, won: true })
  assert.equal(next.label, 'Fjordrush')
  assert.equal(next.href, '/fjordrush.html')
  assert.equal(log.last.time, 30210)
})

test('New tour scores keep the old personal best and count as one discipline', () => {
  const profile = { created: 10, id: 'test', days: 0, best: { tur: 1200, race: 6000 } }
  const improved = award(profile, profile.id, 11, '2026-12-20', 'tur4', 970, 123456)
  assert.deepEqual(improved.best, { tur: 1200, race: 6000, tur4: 970 })
  assert.equal(improved.seed, 123456)
  assert.equal(improved.days, 1)
  assert.deepEqual(colorsFor(improved), [8])
})
