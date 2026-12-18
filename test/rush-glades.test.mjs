import test from 'node:test'
import assert from 'node:assert/strict'
import { createCourse } from '../src/rush/course.js'
import { createRace, stepRace } from '../src/rush/race.js'
import { passGlade } from '../src/rush/sections.js'

function forkLine(g, s) {
  const t = Math.max(0, Math.min(1, (s - g.start) / (g.entry - 8 - g.start)))
  return g.startX + (g.x - g.startX) * t * t * (3 - 2 * t)
}

test('Both lit trails stay open and have paired tree anchors on seeded hills', () => {
  for (let seed = 1; seed <= 100; seed++) {
    const course = createCourse(seed)
    assert.equal(course.glades.length, 2)
    for (const g of course.glades) {
      for (const o of course.obstacles) {
        if (o.s < g.start || o.s > g.exit) continue
        assert.ok(Math.abs(o.x - forkLine(g, o.s)) > o.r + 2, JSON.stringify({ seed, g, o }))
      }
      for (let at = g.entry; at <= g.exit; at += 8) {
        assert.equal(course.surface(g.x, at), 'ice')
        for (const side of [-1, 1])
          assert.ok(
            course.obstacles.some((o) => o.type === 'pine' && o.s === at && o.x === g.x + side * g.halfWidth),
          )
      }
    }
  }
})

test('Only an uninterrupted crossing earns the forest boost, once, with a hard speed cap', () => {
  const course = createCourse(893617)
  const g = course.glades[0]
  for (const interrupt of [{ x: g.x + 5 }, { air: 3 }, { fall: 2 }, null]) {
    const r = { x: g.x, v: 48, vx: 0, vy: -20, air: 0, fall: 0 }
    for (let s = g.entry; s <= g.exit; s++) {
      Object.assign(r, { x: g.x, air: 0, fall: 0, s }, s === g.s ? interrupt : null)
      passGlade(r, course, s - 1, 3)
    }
    assert.equal(r.event?.kind, interrupt ? undefined : 'glade')
    assert.ok(Math.abs(Math.hypot(r.v, r.vy) - (interrupt ? 52 : 60)) < 1e-9)
    r.v = 30
    for (r.s = g.entry; r.s <= g.exit; r.s++) passGlade(r, course, r.s - 1, 4)
    assert.equal(r.v, interrupt ? 39.6 : 30)
  }
  const cut = { x: g.x, s: g.exit, v: 30, vx: 0, vy: 0, air: 0 }
  passGlade(cut, course, g.exit - 1, 5)
  assert.equal(cut.v, 30)
})

test('A skier can take both forest lines with regular steering alone', () => {
  for (const seed of [893617, 557856, 123456, 999999]) {
    const course = createCourse(seed)
    const race = createRace(course, [{ id: 'a', start: 0 }])
    const [r] = race.riders
    const keys = new Map()
    const cleared = new Set()
    while (r.s < 760 && race.time < 35) {
      if (race.tick % 6 === 0) {
        const ahead = r.s + r.v * 0.85
        const g = course.glades.find((g) => ahead >= g.start && ahead <= g.s + 95)
        let x = course.line(ahead)
        if (g) {
          const t = Math.min(1, (g.s + 95 - ahead) / 86)
          x += (forkLine(g, ahead) - x) * t * t * (3 - 2 * t)
        }
        const error = x - (r.x + r.vx * 0.85)
        keys.set(r.id, { steer: Math.abs(error) > 1 ? Math.sign(error) : 0 })
      }
      stepRace(race, keys)
      assert.equal(r.fall, 0)
      if (r.event?.kind === 'glade') cleared.add(r.lastGlade)
    }
    assert.deepEqual(
      [...cleared],
      course.glades.map((g) => g.s),
    )
  }
})
