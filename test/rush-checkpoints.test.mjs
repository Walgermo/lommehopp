import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkpointTimes } from '../src/rush/checkpoints.js'

test('Interpolated downhill splits are per rider, counted once through falls and fixed to simulation time', () => {
  const { sample } = checkpointTimes({ length: 90 })
  const a = (s, t) => sample({ id: 'left', s }, t)
  const b = (s, t) => sample({ id: 'right', s }, t)
  const times = a(25, 1)
  assert.deepEqual(times, [null, null, null])
  assert.deepEqual(a(35, 1.5), [1250, null, null])
  assert.equal(a(24, 2), times)
  assert.deepEqual(a(60, 4), [1250, 4000, null])
  assert.deepEqual(b(75, 5), [2000, 4000, null])
  assert.deepEqual(a(112, 6), [1250, 4000, null])
  assert.deepEqual(sample({ id: 'left', s: 114, finish: 6155.6 }, 6.16), [1250, 4000, 6156])
  assert.deepEqual(b(90, 7), [2000, 4000, null])
})
