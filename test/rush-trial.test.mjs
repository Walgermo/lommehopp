import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createCourse } from '../src/rush/course.js'
import { startTrial, trialBest } from '../src/rush/trial.js'
import { createRace, stepRace } from '../src/rush/race.js'

const course = createCourse(123456)
const player = { id: 'solo', name: 'Lin', start: 0 }
function memory() {
  const records = new Map()
  return { getItem: (key) => records.get(key), setItem: (key, value) => records.set(key, value) }
}

test('Solo trial ignores early jumps, uses race clock, saves only a finished personal best', () => {
  const store = memory()
  const a = startTrial(course, player, store)
  const control = { steer: 0, tilt: 0, jump: true }
  a.control(control)
  a.advance(3)
  assert.equal(a.frame.phase, 'race')
  assert.equal(a.frame.tick, 0)
  a.advance(1)
  assert.equal(trialBest(store, null, course.seed), undefined)
  const ref = createRace(course, [player])
  const inputs = new Map()
  for (let i = 0; i < 60; i++) stepRace(ref, inputs)
  assert.equal(a.frame.riders[0].s, ref.riders[0].s)
  a.advance(120)
  assert.ok(a.result.pb)
  assert.equal(a.result.splits[2], Math.round(a.frame.riders[0].finish))
  assert.equal(trialBest(store, 'another', course.seed), undefined)
  assert.equal(trialBest(store, null, course.seed + 1), undefined)
  const b = startTrial(course, player, store)
  b.advance(9)
  assert.ok(Math.abs(b.delta()) < 10)
  while (!b.result) b.advance(1 / 30)
  assert.equal(b.result.pb, false)
  assert.equal(b.delta(), 0)
  assert.deepEqual(b.splits, a.splits)
  const time = b.frame.time
  b.advance(3)
  assert.equal(time, b.frame.time)
})

test('Damaged pace data cannot obstruct a new run or a timeout', () => {
  const store = { getItem: () => '{', setItem: assert.fail }
  const run = startTrial(course, player, store)
  assert.equal(run.best, undefined)
  run.advance(3)
  run.frame.tick = 7199
  run.advance(1)
  assert.equal(run.result.pb, false)
  assert.equal(run.result.splits[2], null)
})

test('A slower second tab cannot erase the new best or replace its route', () => {
  const store = memory()
  const first = startTrial(course, player, store)
  const second = startTrial(course, player, store)
  second.control({ steer: -1, tilt: 0 })
  second.advance(3 + 250 / 60)
  second.control({ steer: 0, tilt: 0 })
  first.advance(123)
  second.advance(123)
  assert.ok(second.splits[2] > first.splits[2])
  assert.equal(second.result.pb, false)
  assert.deepEqual(second.result.best.splits, first.splits)
  const best = trialBest(store, null, course.seed)
  assert.deepEqual(best.splits, first.splits)
  assert.equal(best.line.length, best.pace.length)
})

test('Rekk ferja draws the splash on the last fixed step, even after a jump', () => {
  const trial = startTrial(createCourse(547451), player, null)
  trial.advance(3)
  let jumped = false
  while (!trial.result) {
    if (!jumped && trial.frame.riders[0].s >= 1000) {
      trial.control({ jump: true })
      jumped = true
    }
    trial.advance(1 / 60)
  }
  const shot = trial.picture()
  assert.ok(jumped && shot.riders[0].finish != null)
  assert.equal(shot.riders[0].y, 0)
  assert.equal(Math.round(shot.riders[0].finish), trial.splits[2])
  assert.equal(shot.time, trial.frame.time)
})
