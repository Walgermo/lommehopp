import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createJump, EDGE, stepJump } from '../src/jump.js'
import { METRE } from '../src/physics.js'
import { cmToEdge, marker, timingPhase, timingResult } from '../src/timing.js'

test('Satsmåleren følger avstand fra alle 19 bommer. Ett trykk låser satsen.', () => {
  for (let start = -9; start <= 9; start++) {
    const run = createJump(start)
    const initial = cmToEdge(run.s)
    assert.equal(marker(initial, run.gate), 0)
    assert.equal(marker(0, run.gate), 1)
    let press
    while (!run.took) {
      const distance = cmToEdge(run.s)
      if (distance <= 11 && press === undefined) press = run.s
      stepJump(run, press === undefined ? 0 : 2)
    }
    assert.equal(run.trigger, press)
    assert.equal(timingPhase(cmToEdge(run.trigger)), 'hit')
    assert.ok(run.quality > 0.97)
  }
  assert.match(timingResult(EDGE - 0.21 / METRE), /For tidlig/)
  assert.match(timingResult(EDGE - 0.03 / METRE), /For sent/)
  assert.equal(timingResult(null), 'Uten sats')
})
