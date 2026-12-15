import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createJump, EDGE, stepJump } from '../src/jump.js'
import { METRE } from '../src/physics.js'
import { cmToEdge, timingPhase, timingResult } from '../src/timing.js'

test('Ett trykk låser satsen og gir tilbakemelding fra alle 19 bommer.', () => {
  for (let start = -9; start <= 9; start++) {
    const run = createJump(start)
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
