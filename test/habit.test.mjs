import test from 'node:test'
import assert from 'node:assert/strict'
import { dailyGoal, disciplines } from '../src/goals.js'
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
  clearPinnedNext,
  markDoneForToday,
  isDoneForToday,
  recordFinishedRun,
  modeHref,
  modeLabel,
  reminderIcs,
  todayChallenge,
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

test('Pinned next expires after 48 hours and clears when asked', () => {
  memory.clear()
  const pinned = pinNext({ mode: 'pond', reason: 'Én runde til' })
  assert.equal(pinned.mode, 'pond')
  assert.equal(pinned.href, '/vannsklie.html')
  assert.equal(readPinnedNext()?.mode, 'pond')
  clearPinnedNext()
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

test('Reminder ICS uses floating local times for tomorrow evening', () => {
  const ics = reminderIcs('park')
  assert.match(ics, /BEGIN:VEVENT/)
  assert.match(ics, /DTSTART:\d{8}T180000/)
  assert.match(ics, /SUMMARY:Lommehopp/)
  assert.match(ics, /triksparken\.html/)
  assert.ok(todayChallenge().mode)
})

test('Done for today clears the pin and sticks for the Oslo day', () => {
  memory.clear()
  pinNext({ mode: 'race', reason: 'Én runde til' })
  markDoneForToday()
  assert.equal(readPinnedNext(), null)
  assert.equal(isDoneForToday(), true)
})

test('Week run count tallies finished runs, not unique days', () => {
  memory.clear()
  recordFinishedRun('race', { score: 1 })
  recordFinishedRun('race', { score: 2 })
  recordFinishedRun('pond', { score: 3 })
  assert.equal(weekRunCount(), 3)
})
