import test from 'node:test'
import assert from 'node:assert/strict'
import { edgeLoad } from '../src/rush/edge-load.js'

test('The gate loads the steel first, then the knees, including on replay seeks', () => {
  for (const kind of ['gate', 'glade']) {
    const r = Object.freeze({ v: 34, lean: 0.6, event: { kind, time: 7 } })
    const carve = edgeLoad(r, 6.9)
    const peak = edgeLoad(r, 7.09)
    assert.ok(peak > carve + 2)
    assert.ok(edgeLoad(r, 7.09, 0.056) < peak)
    assert.ok(edgeLoad(r, 7.146, 0.056) > edgeLoad(r, 7.146))
    assert.equal(edgeLoad(r, 7.5), carve)
    assert.equal(edgeLoad(r, 7.09), peak)
    assert.equal(edgeLoad({ ...r, event: { kind: 'fruit', time: 7 } }, 7.09), carve)
  }
})

test('Both directions of a fast carve load the edge equally, only on the slope', () => {
  const r = { v: 32, lean: 1 }
  assert.equal(edgeLoad(r, 1), edgeLoad({ ...r, lean: -1 }, 1))
  assert.ok(edgeLoad(r, 1) > edgeLoad({ ...r, v: 10 }, 1))
  for (const flag of ['air', 'grind', 'onDeck', 'fall', 'finish', 'skim']) {
    assert.equal(edgeLoad({ ...r, [flag]: 1 }, 1), 0, flag)
  }
})
