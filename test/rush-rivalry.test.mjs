import assert from 'node:assert/strict'
import { test } from 'node:test'
import { recordHeat } from '../src/rush/rivalry.js'

function fixture() {
  const data = new Map()
  const store = { getItem: key => data.get(key), setItem: (k, v) => data.set(k, v) }
  const play = (round, finish, other, changes = {}, who = 'me') => recordHeat({
    phase: 'results', daily: true, seed: 123456, round,
    rivals: { me: 'personal', them: 'pair' },
    riders: [{ id: 'me', name: 'Ski', finish }, { id: 'them', name: 'Ski', finish: other }],
    ...changes
  }, who, store)
  return { play, data }
}

test('Rivals survive room changes, isolate profiles and count a reconnect only once', () => {
  const { play, data } = fixture()
  const first = play(1, 35000, 35500)
  assert.deepEqual(first.scores.get('them'), [1, 0])
  assert.deepEqual(play(1, 35000, 35500), first)
  const newRoom = play(1, null, null, {
    riders: [{ id: 'again', finish: 34999 }, { id: 'new', finish: null }],
    rivals: { again: 'personal', new: 'pair' }, daily: false
  }, 'again')
  assert.deepEqual(newRoom.scores.get('new'), [2, 0])
  assert.equal(newRoom.streak, 2)
  assert.equal(newRoom.best, null)
  assert.ok(![...data.values()][0].includes('Ski'))
  const other = play(3, null, 35200, { rivals: { me: 'other', them: 'pair' } })
  assert.deepEqual(other.scores.get('them'), [0, 1])
  assert.equal(other.longest, 0)
  const loss = play(3, 35100, 35000)
  assert.deepEqual(loss.scores.get('them'), [2, 1])
  assert.equal(loss.streak, 0)
  assert.equal(loss.longest, 2)
  assert.equal(loss.best, 35000)
  assert.equal(loss.improved, false)
})

test('A shared win keeps streaks alive, a double DNF earns nothing and a new daily course resets its time', () => {
  const { play } = fixture()
  play(1, 36000, 36100)
  const tie = play(2, 35000, 35000)
  assert.equal(tie.improved, true)
  assert.equal(tie.streak, 2)
  assert.deepEqual(tie.scores.get('them'), [1, 0])
  const dnf = play(3, null, null, { seed: 456789 })
  assert.equal(dnf.streak, 0)
  assert.equal(dnf.best, null)
  assert.deepEqual(dnf.scores.get('them'), [1, 0])
  const fresh = play(4, 38000, 37000, { seed: 456789 })
  assert.equal(fresh.best, 38000)
  assert.equal(fresh.improved, true)
})

test('Spectators, stale race frames and anonymous clients never create records', () => {
  const { play, data } = fixture()
  play(1, 1, 2, { riders: [] })
  play(1, 1, 2, { phase: 'race' })
  play(1, 1, 2, { rivals: undefined })
  assert.equal(data.size, 0)
})
