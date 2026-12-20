import test from 'node:test'
import assert from 'node:assert/strict'
import { startFree, stepFree } from '../src/freeride.js'
import { recordSnowFrame } from '../src/edge-spray.js'
import { createDescent } from '../src/wild.js'
import { rewind, rewindTicks } from '../src/fri-practice.js'

test('Frikjøring v3 archives preserve the descent and original multiplier', () => {
  for (const [start, ticks, score] of [
    [0, 3071, 1044],
    [-2, 3094, 1261],
  ]) {
    const m = createDescent(123456, 3)
    const r = startFree(start, m)
    while (r.status === 'running') stepFree(r, 0, m)
    assert.deepEqual([r.tick, r.points], [ticks, score])
  }
})

test('Straight repeated hops alone stop at ×1.25. Rock passes and landings can reach ×2', () => {
  const m = createDescent(567092)
  const r = startFree(0, m)
  const actions = []
  while (r.tick < 1983 && r.status === 'running') {
    stepFree(r, r.tick % 152 ? 0 : 16, m)
    if (r.tick === r.lastMove) actions.push([r.lastSkill, r.chain])
  }
  assert.deepEqual(actions.slice(-6), [
    ['air', 2],
    ['air', 2],
    ['air', 2],
    ['pass', 3],
    ['air', 4],
    ['pass', 5],
  ])
})

test('Wind swaps the opening powder bowl and exposed ridge between mountains', () => {
  const mountains = [createDescent(794401), createDescent(231331)]
  assert.notEqual(mountains[0].wind, mountains[1].wind)
  for (const m of mountains) {
    assert.ok(m.ice(m.wind * 30, 140) >= 0.75)
    assert.ok(m.powder(-m.wind * 30, 140) >= 0.68)
    for (const side of [-1, 1]) {
      const r = startFree(9 * side, m)
      while (r.status === 'running' && r.s < 160 && r.tick < 2400)
        stepFree(r, r.tick >= 360 && r.tick < 570 ? side : 0, m)
      assert.ok(r.s >= 160 && side * r.x > 24 && r.points > 0)
    }
  }
})

test('Replaying the same five seconds of unranked practice restores physical contact, slide and score', () => {
  const m = createDescent(123456)
  const frames = []
  const r = startFree(0, m)
  while (r.status === 'running') {
    stepFree(r, 0, m)
    frames.push(recordSnowFrame(r, frames.at(-1), 0))
  }
  const { run, prefix } = rewind(frames, m, 0)
  assert.equal(run.tick, frames.length - rewindTicks)
  assert.deepEqual(rewind(frames.slice(0, 120), m, 5), { run: startFree(5, m), prefix: [] })
  while (run.status === 'running') {
    stepFree(run, 0, m)
    const frame = recordSnowFrame(run, prefix.at(-1), 0)
    assert.deepEqual(frame, frames[prefix.length])
    prefix.push(frame)
  }
  assert.equal(run.tick, r.tick)
})
