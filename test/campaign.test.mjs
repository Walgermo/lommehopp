import test from 'node:test'
import assert from 'node:assert/strict'
import { create } from '../src/campaign/fjord.js'
import {
  fresh,
  complete,
  open,
  next,
  award,
  journal,
  saveKey,
  versions,
  legs,
  destinations,
  finished,
  cleared,
  sections,
  village,
} from '../src/campaign/journey.js'

const samples = {
  summit: { ms: 6343, pin: 0 },
  fork: { line: -1 },
  rock: { clearance: 0.3 },
  jump: { gate: 10, cm: 249 },
  park: { variety: 1, tricks: 1, points: 625 },
  cafe: { chain: 19 },
  cabin: { secondary: 6 },
  pond: { gates: 2, centres: 1 },
  fjord: { marks: 1, gold: 0, ms: 39228 },
}
const store = () => {
  const data = new Map()
  return {
    getItem: (key) => data.get(key),
    setItem: (key, value) => data.set(key, value),
    removeItem: (key) => data.delete(key),
  }
}
function win(book, id, stats = samples[id]) {
  book.select(id)
  const record = book.attempt(id, versions[id])
  assert.ok(record({ won: true, stats }))
  assert.equal(record({ won: true, stats }), false)
}
function travel(book, id) {
  for (let i = 0; i < sections; i++) {
    assert.equal(cleared(book.state, id), i)
    win(book, id, { points: 100 })
  }
}
function villageStart(book) {
  win(book, 'summit')
  travel(book, 'ridge')
  win(book, 'fork')
  win(book, 'rock')
  travel(book, 'kite')
}
test('Every branch and village order delivers in seven stops and permits full catch-up', () => {
  for (const first of ['jump', 'rock'])
    for (const a of village)
      for (const b of village) {
        if (a === b) continue
        const memory = store()
        const game = journal(null, memory)
        assert.equal(open(game.state, 'fjord'), false)
        win(game, 'summit')
        travel(game, 'ridge')
        win(game, 'fork', { line: first === 'jump' ? 1 : -1 })
        assert.equal(game.state.active, first)
        const other = first === 'jump' ? 'rock' : 'jump'
        assert.equal(open(game.state, other), false)
        win(game, first)
        travel(game, 'kite')
        win(game, a)
        win(game, a)
        assert.equal(open(game.state, 'pond'), false)
        assert.equal(open(game.state, b), false)
        travel(game, 'rounds')
        win(game, b)
        travel(game, 'forest')
        win(game, 'pond')
        travel(game, 'channel')
        win(game, 'fjord')
        const again = journal(null, memory)
        const firstCard = structuredClone(again.state.first)
        assert.equal(Object.keys(firstCard).length, 7)
        assert.equal(next(again.state), 'fork')
        win(again, 'fork', { line: first === 'jump' ? -1 : 1 })
        win(again, other)
        win(
          again,
          village.find((k) => k !== a && k !== b),
        )
        win(again, 'summit', { ms: 6240, pin: 1 })
        assert.deepEqual(again.state.first, firstCard)
        assert.equal(again.state.stamps.summit.ms, 6240)
        assert.ok(complete(journal(null, memory).state))
      }
})

test('All reachable unlock states allow all nine stamps', () => {
  const seen = new Set()
  function visit(s) {
    const key =
      Object.keys(s.stamps).sort().join() +
      ':' +
      [...s.exits].sort().join() +
      ':' +
      legs.map((id) => cleared(s, id)).join()
    if (seen.has(key)) return
    seen.add(key)
    const options = destinations.filter((id) => open(s, id) && !s.stamps[id] && !finished(s, id))
    if (!options.length && s.exits.length !== 1) assert.ok(complete(s))
    for (const id of options.filter((id) => id !== 'fork'))
      visit(award(structuredClone(s), id, samples[id] ?? { points: 100 }))
    if (open(s, 'fork')) for (const line of [-1, 1]) visit(award(structuredClone(s), 'fork', { line }))
  }
  visit(fresh())
  assert.equal(seen.size, 268)
})
test('Practice, invalid versions, failures, duplicate callbacks and other profiles cannot grant stamps', () => {
  const memory = store(),
    game = journal(null, memory)
  const clear = { won: true, stats: samples.summit }
  assert.equal(game.attempt('summit', versions.summit, true)(clear), false)
  assert.equal(game.attempt('summit', 'retired')(clear), false)
  assert.equal(game.attempt('pond', versions.pond)({ won: true, stats: samples.pond }), false)
  const record = game.attempt('summit', versions.summit)
  assert.equal(record({ won: false }), false)
  assert.equal(record(clear), false)
  assert.equal(next(game.state), 'summit')
  win(game, 'summit')
  assert.equal(next(journal('another', memory).state), 'summit')
  memory.setItem(saveKey(null), '{broken')
  assert.equal(next(journal(null, memory).state), 'ridge')
})
test('An older page can add a different stamp, but cannot resurrect a reset trip', () => {
  const local = store(),
    a = journal(null, local)
  villageStart(a)
  win(a, 'cafe')
  travel(a, 'rounds')
  const b = journal(null, local)
  win(a, 'park')
  win(b, 'cabin')
  assert.equal(next(b.state), 'forest')
  const record = a.attempt('park', versions.park)
  b.reset()
  assert.throws(() => record({ won: true, stats: samples.park }), /reset/)
  assert.equal(next(journal(null, local).state), 'summit')
})
test('Blocked persistence degrades to tab then portable checkpoint', () => {
  const blocked = {
    getItem() {
      throw Error()
    },
    setItem() {
      throw Error()
    },
  }
  const tab = store()
  const a = journal(null, blocked, tab)
  assert.equal(a.level, 'session')
  win(a, 'summit')
  assert.equal(next(journal(null, blocked, tab).state), 'ridge')
  const b = journal(null, blocked, blocked)
  b.guide(true)
  win(b, 'summit')
  assert.equal(b.level, 'memory')
  const c = journal(null, blocked, blocked, b.carry)
  assert.equal(c.state.guided, true)
  assert.equal(next(c.state), 'ridge')
})
test('Solo ferry needs a real mark and a full finish, including after retry', () => {
  const game = create()
  for (const kind of ['idle', 'manual', 'demo', 'guided']) {
    game.reset()
    let result
    for (let i = 0; i < 15000 && !result; i++)
      result = game.step({
        guided: kind === 'guided',
        demo: kind === 'demo',
        right: kind === 'guided' ? i === 10 : kind === 'manual' && i >= 1200 && i < 1320,
      })
    assert.equal(result.won, kind !== 'idle', kind)
    if (kind === 'idle') assert.equal(result.stats.ms, 31069)
    else assert.ok(result.stats.marks > 0)
    assert.equal(game.step({}), undefined)
  }
})

test('Recovering a tab save keeps other village clears and honors a newer reset', () => {
  const local = store(),
    tab = store()
  const main = journal(null, local)
  villageStart(main)
  win(main, 'cabin')
  travel(main, 'rounds')
  const full = {
    getItem: local.getItem,
    setItem() {
      throw Error('quota')
    },
  }
  const temp = journal(null, full, tab)
  win(temp, 'cafe')
  win(main, 'park')
  const merged = journal(null, local, tab)
  assert.equal(open(merged.state, 'forest'), true)
  travel(merged, 'forest')
  const stale = journal(null, full, tab)
  const finish = stale.attempt('pond', versions.pond)
  main.reset()
  assert.throws(() => finish({ won: true, stats: samples.pond }), /reset/)
  assert.equal(next(journal(null, local, tab).state), 'summit')
})

test('Sections persist in order, retries preserve best score and demos cannot advance', () => {
  const local = store(),
    a = journal(null, local)
  win(a, 'summit')
  const winPart = { won: true, stats: { points: 2 } }
  assert.equal(a.attempt('ridge', versions.ridge, false, 1)(winPart), false)
  assert.equal(a.attempt('ridge', versions.ridge, true, 0)(winPart), false)
  win(a, 'ridge', { points: 7 })
  const b = journal(null, local)
  assert.equal(b.attempt('ridge', versions.ridge, false, 0)(winPart), true)
  assert.deepEqual(b.state.legs.ridge, [7])
  assert.equal(open(b.state, 'fork'), false)
  assert.equal(b.attempt('ridge', versions.ridge)({ won: false }), false)
  win(b, 'ridge', { points: 5 })
  win(journal(null, local), 'ridge', { points: 6 })
  const resumed = journal(null, local)
  assert.deepEqual(resumed.state.legs.ridge, [7, 5, 6])
  assert.equal(next(resumed.state), 'fork')
})
test('Original postcards and partial trips migrate only past crossings', () => {
  const local = store()
  const legacy = {
    ...fresh(),
    version: 1,
    exits: ['rock'],
    stamps: { ...samples },
  }
  delete legacy.legs
  delete legacy.stamps.jump
  delete legacy.stamps.cabin
  legacy.first = { ...legacy.stamps }
  local.setItem(saveKey(null), JSON.stringify(legacy))
  const game = journal(null, local)
  assert.deepEqual(game.state.first, legacy.first)
  assert.ok(legs.every((id) => finished(game.state, id)))
  delete legacy.stamps.pond
  delete legacy.stamps.fjord
  delete legacy.stamps.park
  legacy.first = null
  local.setItem(saveKey(null), JSON.stringify(legacy))
  const partial = journal(null, local)
  assert.deepEqual(Object.keys(partial.state.legs), ['ridge', 'kite'])
  assert.equal(next(partial.state), 'rounds')
})

test('Concurrent first village finishes cannot bypass the rounds or lose a stamp', () => {
  const local = store()
  const a = journal(null, local)
  villageStart(a)
  const b = journal(null, local)
  const first = a.attempt('cabin', versions.cabin)
  const second = b.attempt('park', versions.park)
  assert.ok(first({ won: true, stats: samples.cabin }))
  assert.ok(second({ won: true, stats: samples.park }))
  const resumed = journal(null, local)
  assert.ok(resumed.state.stamps.park && resumed.state.stamps.cabin)
  assert.equal(next(resumed.state), 'rounds')
  assert.equal(open(resumed.state, 'forest'), false)
  travel(resumed, 'rounds')
  assert.equal(next(resumed.state), 'forest')
})
