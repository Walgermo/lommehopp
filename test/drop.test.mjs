import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dropFrame, dropTail } from '../src/drop.js'

for (const [name, seconds, solo] of [
  ['solo', 2.65, true],
  ['retry', 2, true],
  ['rush', 3, false],
]) {
  test(name + ' arrives from downhill, stops before release and hands off at the start signal', () => {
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
