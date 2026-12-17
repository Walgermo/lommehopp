import test from 'node:test'
import assert from 'node:assert/strict'
import { createSplit } from '../src/rush/split.js'
import { createCourse } from '../src/rush/course.js'
import { createRace, stepRace } from '../src/rush/race.js'

const course = createCourse(557856)
const players = [
  { id: 'left', start: -0.125 },
  { id: 'right', start: 0.125 },
]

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
