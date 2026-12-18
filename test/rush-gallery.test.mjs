import test from 'node:test'
import assert from 'node:assert/strict'
import { cabinX, forestLift, nearestCar, villageLift } from '../src/crossing.js'
import { roofLine, shelterAt } from '../src/rush/bridge.js'
import { createCourse } from '../src/rush/course.js'

test('The lower shortcut has clear headroom, solid posts and local acoustic cover', () => {
  for (let seed = 1; seed <= 100; seed++) {
    const course = createCourse(seed)
    const [open, g] = course.glades
    assert.equal(shelterAt(open, open.x, open.s), 0)
    assert.equal(shelterAt(g, course.line(g.s), g.s), 0)
    assert.equal(shelterAt(g, g.x, g.entry - 1), 0)
    assert.equal(shelterAt(g, g.x, g.exit + 1), 0)
    assert.ok(shelterAt(g, g.x, g.entry) > 0 && shelterAt(g, g.x, g.entry) < 1)
    assert.equal(shelterAt(g, g.x, g.s), 1)
    assert.equal(course.obstacles.filter((o) => o.bridge).length, 8)
    const roof = roofLine(g, course.height)
    for (let s = g.entry; s <= g.exit; s++)
      for (let dx = -4; dx <= 4; dx++) assert.ok(roof.eave(s) - course.height(g.x + dx, s) > 4)
  }
})

test('The passing sound follows the nearest rendered car across replay and cable wrap', () => {
  for (const line of [villageLift, forestLift]) {
    for (const t of [0, 1.23, 31, 45, 90, 12.1]) {
      const cars = Array.from({ length: (2 * line.span) / line.spacing }, (_, i) => cabinX(line, t, i))
      for (const x of cars) {
        assert.ok(x >= -line.span && x < line.span)
        assert.equal(nearestCar(line, x, t), 0)
        assert.ok(Math.abs(nearestCar(line, x + 2, t) + 2) < 1e-8)
      }
    }
  }
})
