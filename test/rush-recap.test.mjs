import test from 'node:test'
import assert from 'node:assert/strict'
import { comparison, duration, recapPlan } from '../src/rush/recap.js'
import { createHighlights, shotAt } from '../src/rush/highlights.js'
import { createCourse } from '../src/rush/course.js'
import { createSplit } from '../src/rush/split.js'

const a = { id: 'a', name: 'Ada', finish: 60123.2, stats: { style: 75, splash: 30 } }
const b = { id: 'b', name: 'Bo', finish: 60123.4, stats: { style: 125, splash: 100 } }
const c = { id: 'c', name: 'Cato', finish: null }
const finish = { kind: 'finish', duration: 4 }
const shots = [{ kind: 'fall', duration: 3.5 }, finish]

test('Water contact decides the recap even when the runner-up leads on style, splash and rounded times tie', () => {
  assert.equal(duration(a.finish), '1:00,123')
  assert.equal(duration(a.finish), duration(b.finish))
  assert.deepEqual(comparison([b, c, a], 'a'), { pair: [a, b], title: 'Du vant!' })
  assert.deepEqual(comparison([b, c, a], 'c'), { pair: [a, c], title: 'Ada vant!' })
  assert.deepEqual(comparison([b, c, a], 'spectator').pair, [a, b])
  assert.deepEqual(comparison([b, a]).pair, [b, a])
  assert.equal(comparison([a, { ...b, finish: a.finish }], 'a').title, 'Delt seier!')
  assert.equal(comparison([c, { ...b, finish: null }], 'c').title, 'Ingen i fjorden')
})

test('One finish clip before scores, even when a fall was captured first, always leaving time for a vote', () => {
  const plan = recapPlan(shots, false, 15)
  assert.equal(plan.clip, finish)
  assert.equal(plan.summary, plan.hold + finish.duration)
  assert.ok(plan.end > plan.summary && plan.end <= 7)
  assert.equal(recapPlan(shots, true).summary, 0)
  assert.equal(recapPlan([], false).summary, 0)
  assert.equal(recapPlan(shots, false, 12).summary, 0)
  assert.equal(recapPlan(shots, false, 9), null)
})

test('A split-screen replay follows the actual winner from dry approach to splash and leaves the duel untouched', () => {
  const game = createSplit(createCourse(557856), [
    { id: 'left', name: 'Ada', start: -0.125 },
    { id: 'right', name: 'Bo', start: 0.125 },
  ])
  const h = createHighlights()
  while (game.frame.phase !== 'results') {
    game.advance(1 / 15)
    h.record(game.frame)
  }
  const { clip } = recapPlan(h.pick(game.frame), false)
  const [winner] = [...game.frame.riders].sort((a, b) => a.finish - b.finish)
  assert.equal(clip.focusId, winner.id)
  const sample = time => shotAt(clip, time).frame.riders.find(r => r.id === winner.id)
  assert.equal(sample(0).finish, null)
  assert.equal(sample(clip.duration).finish, winner.finish)
  assert.deepEqual(sample(clip.duration).stats, winner.stats)
  assert.notEqual(sample(clip.duration).stats, winner.stats)
  assert.equal(game.frame.phase, 'results')
})
