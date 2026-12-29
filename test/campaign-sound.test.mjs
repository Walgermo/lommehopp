import test from 'node:test'
import assert from 'node:assert/strict'
import { create as crossing } from '../src/campaign/crossings.js'
import { create as rounds } from '../src/campaign/rounds.js'

test('Only one crossing cue per physics step, including the gate on the first harbour sign', () => {
  for (const id of ['kite', 'channel']) {
    const events = []
    let tick = 0
    const record = (kind) => events.push({ tick, kind })
    const stage = crossing(id, 2, {
      brake: () => record('brake'),
      gate: (hit) => record(hit ? 'hit' : 'miss'),
      impact: () => record('impact'),
    })
    for (let i = 0; i < 2; i++) {
      stage.reset(2)
      events.length = 0
      let result
      for (tick = 0; tick < 12000 && !result; tick++) result = stage.step({ demo: true })
      assert.ok(result?.won)
      assert.equal(new Set(events.map((e) => e.tick)).size, events.length)
      assert.equal(events.filter((e) => e.kind === 'brake').length, id === 'kite' ? 1 : 3)
      assert.equal(events.filter((e) => e.kind === 'hit').length, id === 'kite' ? 12 : 13)
    }
  }
})

test('Sled cues follow accepted handovers and sharp slowdowns, with the last handover left to the stamp', () => {
  for (const part of [0, 1, 2]) {
    const deliveries = []
    const turns = []
    const stage = rounds('rounds', part, {
      deliver: (collect) => deliveries.push(collect),
      skid: (speed, ice) => turns.push({ speed, ice }),
    })
    for (let tick = 0; tick < 120; tick++) stage.step({ action: true })
    assert.deepEqual(deliveries, [])
    let result
    for (let tick = 0; tick < 18000 && !result; tick++) result = stage.step({ demo: true })
    assert.ok(result?.won)
    assert.deepEqual(deliveries, [part === 1, part === 1, part === 1])
    assert.ok(turns.length && turns.every(({ speed, ice }) => speed > 0 && ice === (part === 2)))
  }
})
