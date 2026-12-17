import test from 'node:test'
import assert from 'node:assert/strict'
import { createShowcase } from '../src/showcase.js'

test('title sequence clears the gate, lands both jumps and loops without growing the recording', () => {
  const show = createShowcase()
  const opening = show(0)
  assert.ok(opening.launch.approach > 0)
  assert.equal(opening.frames.length, 0)
  assert.equal(show(5.4).launch, null)
  const firstJump = show(12)
  assert.ok(firstJump.frame.air > 1)
  assert.ok(show(23.2).frame.air > 1)
  const end = show(26.999)
  assert.equal(end.frame.air, 0)
  assert.ok(end.frames.every((f, i) => f.tick === i + 1 && f.status === 'running'))
  const length = end.frames.length
  const restart = show(27)
  assert.deepEqual(restart.frame, opening.frame)
  assert.notEqual(restart.sky, opening.sky)
  assert.equal(restart.fade, 1)
  assert.deepEqual(show(39).frame, firstJump.frame)
  assert.equal(show(54).frames.length, length)
})
