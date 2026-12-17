import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Scene } from 'three'
import { boardingX, cableway, dropFrame, dropTail } from '../src/drop.js'

for (const [name, seconds, solo] of [
  ['solo', 2.65, true],
  ['retry', 2, true],
  ['rush', 3, false],
]) {
  test(name + ' traverses from the side, stops before release and hands off at the start signal', () => {
    let previous = dropFrame(0, seconds, false, solo)
    assert.ok(previous.approach > 0)
    for (let i = 1; i <= seconds * 120; i++) {
      const frame = dropFrame(i / 120, seconds, false, solo)
      assert.ok(frame.approach <= previous.approach && frame.approach >= 0)
      if (frame.t >= -0.64) assert.equal(frame.approach, 0)
      if (frame.approach > 0) assert.equal(frame.fall, 0)
      previous = frame
    }
    assert.equal(previous.label, 'Kjør!')
    assert.ok(Math.abs(previous.lift - (solo ? dropTail(0) : 0)) < 1e-8)
    assert.equal(dropFrame(0, seconds, true, solo).approach, 0)
  })
}

test('carriers clear both towers and stop at each selected lane before release', () => {
  for (const [solo, limit, span] of [[true, 9, 13.8], [false, 28, 44]]) {
    const duration = solo ? 2 : 3
    for (const x of [-limit, 0, limit]) {
      const parked = boardingX(x, dropFrame(0, duration, false, solo))
      assert.ok(parked > x && parked + 1.1 < span)
      assert.equal(boardingX(x, dropFrame(duration - 0.64, duration, false, solo)), x)
      assert.equal(boardingX(x, dropFrame(0, duration, true, solo)), x)
    }
  }
  for (let i = 0; i <= 90; i++) {
    const f = dropFrame(i / 30, 3, false)
    assert.ok(Math.abs(boardingX(2, f) - boardingX(0, f) - 2) < 1e-9)
  }
})

test('the cable follows the start line and descends only at the outside pylon', () => {
  const span = 13.8
  const height = (x, s) => 100 - 0.6 * s + x * 0.03
  const { structure, base, rise } = cableway(new Scene(), height, span, 420)
  const wires = structure.children.filter((m) => m.geometry.type === 'TubeGeometry')
  assert.equal(wires.length, 2)
  for (const wire of wires) {
    const path = wire.geometry.parameters.path
    for (const { x, y, z } of path.getPoints(100)) {
      if (Math.abs(z) < 1e-6) assert.ok(Math.abs(y - base - rise(x) - 7.82) < 0.01)
      else assert.ok(Math.abs(x - span) < 1e-6 && y > height(x, -z))
    }
  }
})
