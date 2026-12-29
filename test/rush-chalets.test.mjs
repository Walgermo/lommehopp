import test from 'node:test'
import assert from 'node:assert/strict'
import { chalets, seatChalets } from '../src/rush/chalets.js'
import { createCourse } from '../src/rush/course.js'

test('Fjordrush backdrop cabins sit level without changing the race surface', () => {
  const { height } = createCourse(547451)
  const snow = seatChalets(height)
  for (const [x, s, size, yaw] of chalets) {
    const floor = height(x, s)
    // Sample the rotated four-unit log walls, including the stone facing.
    for (const u of [-2.15, 2.15])
      for (const v of [-2.15, 2.15]) {
        const px = x + size * (u * Math.cos(yaw) - v * Math.sin(yaw))
        const ps = s + size * (v * Math.cos(yaw) + u * Math.sin(yaw))
        assert.equal(snow(px, ps), floor)
      }
    for (let u = -67; u <= 67; u++) assert.equal(snow(u, s), height(u, s))
    assert.equal(snow(x, s + 17), height(x, s + 17))
  }
})
