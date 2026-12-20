import assert from 'node:assert/strict'
import test from 'node:test'
import { createRun, groundHeight, HZ, step } from '../src/krasj/physics.js'
import { aimOffset, targets } from '../src/krasj/precision.js'
import { replay, watchRun } from '../src/krasj/run.js'

test('Krasj precision requires each approach and a direct final collision on either fork', () => {
  for (const lane of ['left', 'right']) {
    const r = createRun()
    for (const [i, gate] of targets.entries()) {
      const centre = gate[lane]
      assert.equal(aimOffset(gate, centre), 0)
      r.x = centre
      r.s = gate.s - (i < 2 ? 0.01 : 1.3)
      r.y = groundHeight(r.s, centre)
      step(r, 0)
      assert.deepEqual(r.precisionMarks, [20, 30, 50].slice(0, i + 1))
      assert.equal(r.precision, [20, 50, 100][i])
    }
    while (!r.done) step(r, 0)
    assert.equal(r.precision, 100)
    assert.equal(r.precisionMarks.length, 3)
  }
  const miss = watchRun([[0, 9]])
  assert.deepEqual(miss.precisionMarks, [0, 0, 0])
  assert.equal(miss.precision, 0)
})

test('Scrubbing a cup reconstructs the mark at each crossing, including a jump backwards', () => {
  const inputs = [[0, 9], [190, 1]]
  const run = watchRun(inputs)
  const film = replay(run, inputs, false)
  const first = film.seek(5).frame
  assert.equal(first.precisionMarks.length, 1)
  assert.ok(first.precision > 0)
  assert.ok(first.markTick < 5 * HZ)
  const tick = first.markTick
  assert.deepEqual(film.seek(film.duration).frame.precisionMarks, run.precisionMarks)
  assert.equal(film.seek((tick - 1) / HZ).frame.precision, 0)
  assert.equal(film.seek(tick / HZ).frame.precision, run.precisionMarks[0])
  assert.equal(film.seek(film.duration).frame.precision, run.precision)
})
