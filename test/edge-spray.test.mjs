import assert from 'node:assert/strict'
import test from 'node:test'
import { createDescent, TOUR_VERSION } from '../src/wild.js'
import { startFree, stepFree } from '../src/freeride.js'
import { freerideImpact } from '../src/freeride-camera.js'
import { HZ } from '../src/physics.js'
import { makeEdgeSpray, recordSnowFrame } from '../src/edge-spray.js'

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

test('a recorded Frikjøring landing has the same edge and lens snow after skipped draws and seeks', () => {
  const terrain = createDescent(123456, TOUR_VERSION)
  const rider = startFree(0, terrain)
  const frames = []
  while (rider.tick < 920) {
    stepFree(rider, 0, terrain)
    assert.equal(rider.status, 'running')
    frames.push(recordSnowFrame(rider, frames.at(-1)))
  }
  assert.equal(frames.slice(820, 868).filter((f) => f.snowContact === 'landing').length, 1)
  const sample = makeEdgeSpray()
  const at = (tick) => sample(frames[tick - 1], tick / HZ, false, frames)
  const seek = at(868).slice()
  assert.ok(seek[0] > 0.34 && seek[0] === seek[1])
  assert.equal(seek[3], 860)
  assert.ok(freerideImpact({}, frames, 868).left > 0.63)
  for (const stride of [1, 2, 4]) {
    for (let tick = 800; tick < 868; tick += stride) at(tick)
    assert.deepEqual(at(868), seek)
    assert.deepEqual(at(868), seek)
    assert.deepEqual(at(920), idle)
    assert.deepEqual(at(868), seek)
  }
  assert.deepEqual(sample(null, 868 / HZ, false, frames), idle)
})

test('recording holds an edge through chatter, re-arms on unloading and suppresses spray over ice', () => {
  const frames = []
  for (const r of [flat, turn, { ...turn, lean: 0.54 }, turn, flat, turn, { ...turn, lean: -0.84 }])
    frames.push(recordSnowFrame(r, frames.at(-1)))
  assert.deepEqual(frames.map((r) => r.snowContact), [null, 'carve', null, null, null, 'carve', 'carve'])
  for (let i = 0; i < 8; i++) frames.push(recordSnowFrame({ ...turn, lean: -0.84 }, frames.at(-1)))
  const sample = makeEdgeSpray()
  const burst = sample({ ...turn, tick: frames.length }, 0, true, frames)
  assert.ok(!burst[0] && burst[1] > 0)
  frames.push(recordSnowFrame({ ...turn, hard: 1 }, frames.at(-1)))
  frames.push(recordSnowFrame(turn, frames.at(-1)))
  assert.deepEqual(sample({ ...turn, tick: frames.length }, 0, true, frames), idle)
})
