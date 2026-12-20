import test from 'node:test'
import assert from 'node:assert/strict'
import { createDuel, createSplit, splitCue } from '../src/rush/split.js'
import { createCourse } from '../src/rush/course.js'
import { createRace, stepRace } from '../src/rush/race.js'

const course = createCourse(557856)
const players = [
  { id: 'left', start: -0.125 },
  { id: 'right', start: 0.125 },
]

test('Touch, jump and physical keys on each half stay independent through cancellation and pause', () => {
  const game = createSplit(course, players)
  const ref = createSplit(course, players)
  for (const g of [game, ref]) g.advance(3)
  game.key('KeyA', true, 11)
  game.key('KeyA', true)
  game.key('Numpad6', true, 17)
  game.key('Space', true, 12)
  game.key('Space', false, 12)
  game.key('KeyA', false, 11)
  game.key('Numpad0', true, 19)
  ref.key('KeyA', true)
  ref.key('ArrowRight', true)
  ref.key('Space', true)
  ref.key('Enter', true)
  for (const g of [game, ref]) g.advance(0.15)
  assert.deepEqual(game.frame.riders, ref.frame.riders)
  for (const g of [game, ref]) g.reset()
  game.key('Numpad6', false, 17)
  for (const g of [game, ref]) g.advance(0.15)
  assert.deepEqual(game.frame.riders, ref.frame.riders)
})

test('Local duel splits match across draw rates, reset for each heat and expose the same timed gap to both', () => {
  const duel = createDuel(course, players)
  const game = duel.start()
  const fast = createSplit(course, players)
  game.advance(33)
  for (let i = 0; i < 33 * 144; i++) fast.advance(1 / 144)
  assert.ok(game.times[0][0] > 0)
  assert.deepEqual(game.times, fast.times)
  assert.deepEqual(duel.start().times, [[null, null, null], [null, null, null]])
  const frame = { riders: [{}, {}], phase: 'race', remaining: 60 }
  const times = [[12400, null, null], [null, null, null]]
  const cue = (i) => splitCue({ frame, times }, i)
  frame.time = 12.7
  assert.match(cue(0), /12,400 s/)
  assert.equal(cue(1), '')
  times[1][0] = 12700
  assert.match(cue(0), /−0,300 s/)
  assert.match(cue(1), /\+0,300 s/)
  frame.time = 17
  assert.equal(cue(1), '')
  frame.remaining = 9.1
  frame.riders[0].finish = 16999
  assert.equal(cue(0), '')
  assert.match(cue(1), /10 s/)
})

test('Delt skjerm har felles nedtelling og uavhengige svinger fra første tick', () => {
  const game = createSplit(course, players)
  game.key('KeyA', true)
  game.key('Numpad6', true)
  game.advance(2.5)
  assert.equal(game.frame.phase, 'countdown')
  assert.deepEqual(
    game.frame.riders.map((r) => r.s),
    [0, 0],
  )
  game.advance(0.5)
  assert.equal(game.frame.phase, 'race')
  assert.equal(game.frame.tick, 0)
  game.advance(0.4)
  const [a, b] = game.frame.riders
  assert.ok(a.x < -2 && b.x > 2)
  game.key('Space', true)
  game.key('Space', false)
  game.key('Numpad0', true)
  game.key('Numpad0', false)
  game.key('KeyW', true)
  game.key('Numpad2', true)
  game.advance(0.15)
  assert.ok(a.air > 0 && b.air > 0 && a.pitch < b.pitch)
})

test('Piltaster og Enter styrer kun høyre løper, og pause nullstiller begge', () => {
  const game = createSplit(course, players)
  const reference = createRace(course, players)
  game.advance(3)
  game.key('KeyD', true)
  game.key('Space', true)
  game.key('Numpad4', true)
  game.reset()
  game.key('ArrowRight', true)
  game.key('Enter', true)
  game.key('Enter', false)
  game.key('ArrowDown', true)
  game.advance(0.2)
  const expected = new Map([['right', { steer: 1, tilt: 1, jump: true }]])
  for (let i = 0; i < 12; i++) {
    stepRace(reference, expected)
    expected.get('right').jump = false
  }
  assert.deepEqual(game.frame.riders, reference.riders)
})

test('Samme løype og måltider som romserveren, også ved ulik bildefrekvens', () => {
  const game = createSplit(course, players)
  const reference = createRace(course, players)
  const inputs = new Map()
  for (let i = 0; i < 120 * 60 && reference.riders.some((r) => r.finish == null); i++)
    stepRace(reference, inputs)
  for (let i = 0; i < 123 * 30 && game.frame.phase !== 'results'; i++) game.advance(1 / 30)
  assert.equal(game.frame.phase, 'results')
  const finish = reference.riders.map((r) => r.finish)
  assert.ok(finish.every((t) => t > 0))
  assert.deepEqual(
    game.frame.riders.map((r) => r.finish),
    finish,
  )
  const next = createSplit(course, players, 2)
  assert.equal(next.frame.course, game.frame.course)
  assert.equal(next.frame.round, 2)
  assert.deepEqual(
    next.frame.riders.map((r) => r.finish),
    [null, null],
  )
})

test('Løpet avsluttes etter 20 sekunder om bare én når vannet', () => {
  const game = createSplit(course, players)
  game.advance(4)
  const [a, b] = game.frame.riders
  Object.assign(a, { finish: 1000, finishS: course.length + 40, finishX: 0 })
  game.advance(19.9)
  assert.equal(game.frame.phase, 'race')
  game.advance(0.1)
  assert.equal(game.frame.phase, 'results')
  assert.equal(b.finish, null)
})

function scoreHeat(duel, game, left, right) {
  const [a, b] = game.frame.riders
  Object.assign(a, { finish: left })
  Object.assign(b, { finish: right })
  game.frame.phase = 'results'
  return duel.score()
}

test('Best of three swaps lanes, keeps screen sides and resets after the deciding race', () => {
  const duel = createDuel(course, players)
  const lanes = (game) => game.frame.riders.map((r) => [r.id, r.x])
  let game = duel.start()
  assert.deepEqual(lanes(game), [
    ['left', -2],
    ['right', 2],
  ])
  assert.equal(duel.score(), undefined)
  assert.equal(scoreHeat(duel, game, 35240, 35241).complete, false)
  assert.equal(duel.score().winner.id, 'left')
  assert.deepEqual(duel.wins, { left: 1, right: 0 })

  game = duel.start()
  assert.deepEqual(lanes(game), [
    ['left', 2],
    ['right', -2],
  ])
  game.advance(6)
  game = duel.start() // Restart from pause doesn't consume a heat or change lanes.
  assert.deepEqual(lanes(game), [
    ['left', 2],
    ['right', -2],
  ])
  assert.equal(scoreHeat(duel, game, null, 37800).complete, false)
  assert.deepEqual(duel.wins, { left: 1, right: 1 })

  game = duel.start()
  assert.deepEqual(lanes(game), [
    ['left', -2],
    ['right', 2],
  ])
  const result = scoreHeat(duel, game, 35100, 35000)
  assert.equal(result.winner.id, 'right')
  assert.equal(result.complete, true)
  assert.deepEqual(duel.wins, { left: 1, right: 2 })
  assert.deepEqual(lanes(duel.start()), [
    ['left', 2],
    ['right', -2],
  ])
  assert.deepEqual(duel.wins, { left: 0, right: 0 })
})

test('Ties and timeouts give neither player a point, two straight wins settle the match', () => {
  const duel = createDuel(course, players)
  assert.equal(scoreHeat(duel, duel.start(), 34210, 34210).winner, null)
  assert.equal(scoreHeat(duel, duel.start(), null, null).winner, null)
  assert.deepEqual(duel.wins, { left: 0, right: 0 })
  assert.equal(scoreHeat(duel, duel.start(), 38388, null).complete, false)
  assert.equal(scoreHeat(duel, duel.start(), 34201, 34202).complete, true)
  assert.deepEqual(duel.wins, { left: 2, right: 0 })
})

test('Single race offers immediate rematch and clears the score', () => {
  const duel = createDuel(course, players, 1)
  assert.equal(scoreHeat(duel, duel.start(), 37020, 37021).complete, true)
  duel.start()
  assert.deepEqual(duel.wins, { left: 0, right: 0 })
})
