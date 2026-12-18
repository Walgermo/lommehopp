import assert from 'node:assert/strict'
import test from 'node:test'
import { makeEdgeSpray } from '../src/edge-spray.js'

const flat = { v: 21, lean: 0, air: 0, load: 1 }
const turn = { ...flat, lean: 0.87 }
const idle = new Float32Array(4)

test('a hard turn throws a short burst outside, then waits for another edge', () => {
  const sample = makeEdgeSpray()
  sample(turn, 0, true)
  const left = sample(turn, 0.05, true)[0]
  assert.ok(left > 0 && sample(turn, 0.05, true)[1] === 0)
  assert.ok(sample(turn, 0.05, false)[0] < left)
  assert.ok(sample(turn, 0.2, true)[0] < left)
  assert.deepEqual(sample(turn, 0.33, true), idle)
  assert.deepEqual(sample(turn, 0.48, true), idle)
  const reverse = { ...turn, lean: -0.8 }
  sample(reverse, 0.52, true)
  const [a, b] = sample(reverse, 0.57, true)
  assert.ok(a === 0 && b > 0)
})

test('only a touchdown throws grains on both sides, even between network impulses', () => {
  const sample = makeEdgeSpray()
  const jump = { ...turn, air: 1.1 }
  sample(jump, 0, true)
  assert.deepEqual(sample(jump, 0.1, true), idle)
  sample(flat, 0.2, true)
  const [left, right] = sample(flat, 0.25, true)
  assert.ok(left > 0 && right === left)
  assert.deepEqual(sample(flat, 0.12, true), idle)
  assert.deepEqual(sample({ ...flat, shock: 0.9 }, 0.17, true), idle)
})

test('disabled or non-snow views clear a burst, gentle or unloaded turns stay clear', () => {
  for (const stop of [null, { ...turn, grind: true }, { ...turn, hard: 1 }, { ...turn, skim: 12 }]) {
    const sample = makeEdgeSpray()
    sample(turn, 0, true)
    assert.deepEqual(sample(stop, 0.05, true), idle)
    assert.deepEqual(sample(flat, 0.09, true), idle)
  }
  for (const r of [{ ...turn, lean: 0.44 }, { ...turn, v: 8 }, { ...turn, load: 0 }]) {
    const sample = makeEdgeSpray()
    sample(r, 0, true)
    assert.deepEqual(sample(r, 0.05, true), idle)
  }
})
