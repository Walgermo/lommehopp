import assert from 'node:assert/strict'
import test from 'node:test'
import { contact, looseObjects, pebbleFlight, scatter } from '../src/loose.js'
import { createCourse } from '../src/rush/course.js'
import { createRace, stepRace } from '../src/rush/race.js'

const cone = { x: 0, s: 20, w: 0.2, h: 0.45 }
const rider = (s, x = 0, air = 0) => ({ id: 'r', s, x, air, v: 40 })

test('Ski sweep catches fast and grazing strikes, skips jumps and near misses', () => {
  const a = rider(15),
    b = rider(25)
  const hit = contact(cone, a, b)
  assert.ok(hit.at > 0 && hit.at < 0.5)
  assert.equal(contact(cone, rider(15, 0.46), rider(25, 0.46)).direction, -1)
  assert.equal(contact(cone, rider(15, 0.51), rider(25, 0.51)), undefined)
  assert.equal(contact(cone, rider(15, 0, 0.6), rider(25, 0, 0.6)), undefined)
  assert.equal(contact(cone, rider(15, 0, 2), b), undefined)
  assert.equal(contact({ ...cone, side: 0 }, rider(15, 9), rider(25, 9)), undefined)
})

test('Shoulders can clip the sign above the post, or ski below a high board', () => {
  const board = { ...cone, side: -1.5, h: 3.05 }
  assert.ok(contact(board, rider(15, -1.6), rider(25, -1.6)))
  assert.equal(contact(board, rider(15, 1), rider(25, 1)), undefined)
  assert.equal(contact({ ...board, h: 4 }, rider(15, -1.6), rider(25, -1.6)), undefined)
  assert.ok(contact({ ...board, h: 4 }, rider(15, -1.6, 1), rider(25, -1.6, 1)))
})

test('Split-screen impacts are shared, settle once and reset on restart without sweeping teleports', () => {
  const hits = [],
    world = looseObjects()
  world.register({ ...cone, draw: (...args) => hits.push(args) })
  world.update(1, [rider(15)])
  world.update(1.24, [rider(25), { ...rider(20), id: 'other' }])
  world.update(1.24, [rider(25)])
  assert.equal(hits.length, 1)
  assert.ok(hits[0][0] > 0)
  world.update(2.5, [rider(29)])
  world.update(3, [rider(20)])
  assert.equal(hits.length, 2)
  assert.equal(hits[1][0], 1)
  world.update(0, [rider(0)])
  assert.equal(hits[2][0], 0)
  world.update(0.1, [rider(50)])
  assert.equal(hits.length, 3)
  assert.ok(scatter(0.25, -1, 1).lift > 0)
  assert.equal(scatter(1, -1, 1).lift, 0)
  assert.ok(scatter(1, -1, 1).dx < scatter(1, -1, 0.2).dx)
})

test('Banks leave the racing line, shortcuts and shore open and drag loaded skis in deep powder', () => {
  const c = createCourse(713517)
  let banks = 0
  for (let s = 0; s < 1050; s += 2) {
    assert.equal(c.bankDepth(c.line(s), s), 0)
    for (const side of [-1, 1]) {
      const x = c.line(s) + side * 11
      if (c.bankDepth(x, s) > 0.85 && s >= 50) {
        assert.equal(c.surface(x, s), 'powder')
        banks++
      }
      if (s >= 1010) assert.equal(c.bankDepth(x, s), 0)
    }
  }
  assert.ok(banks > 20)
  for (const g of c.glades) assert.equal(c.bankDepth(g.x, g.s), 0)
  function downhill(depth) {
    const race = createRace(
      {
        length: 1050,
        width: 65,
        height: (_, s) => 600 - 0.6 * s,
        surface: () => 'powder',
        bankDepth: () => depth,
        obstacles: [],
      },
      [{ id: 'a', start: 0 }],
    )
    for (let i = 0; i < 120; i++) stepRace(race, new Map())
    return race.riders[0].v
  }
  assert.ok(downhill(1) < downhill(0) * 0.8)
})

test('Pebbles travel ballistically between the existing contacts on a tilted bed', () => {
  const bed = (x, s) => x * 0.12 - s * 0.45
  for (const side of [-1, 1]) {
    const at = (t) => pebbleFlight(t, side, 0.75, 2, 10, bed)
    for (const t of [0, 0.44, 0.68, 1]) assert.deepEqual(at(t), scatter(t, side, 0.75))
    for (const [t, duration] of [[0.22, 0.44], [0.56, 0.24]]) {
      const p = at(t)
      assert.ok(Math.abs(p.lift - 9.81 * duration ** 2 / 8) < 1e-10)
      assert.ok(Math.abs(at(t - 0.01).dx + at(t + 0.01).dx - 2 * p.dx) < 1e-10)
    }
  }
})
