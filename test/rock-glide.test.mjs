import test from 'node:test'
import assert from 'node:assert/strict'
import { createDescent } from '../src/wild.js'
import { controls, createRun, step } from '../src/physics.js'
import { startFree, stepFree } from '../src/freeride.js'
import { createRace, stepRace } from '../src/rush/race.js'
import { between } from '../src/rush/client.js'
import { rockGlideAt } from '../src/rush/joints.js'
import { finishReaction } from '../src/rush/buoyancy.js'

const course = {
  height: () => 0,
  slope: () => [0, 0],
  ice: () => 0,
  powder: () => 0,
  center: () => 0,
  width: () => 80,
  LENGTH: 1000,
  gate: 0,
  obstacles: [[0, 10, 'rock', 1, 1]],
  shoots: [],
}
const approach = { s: 9.9, y: 0.78, air: 0.78, flight: 3, v: 12, vy: -2, pitch: -0.08 }

test('A flat ski slides over the crown once without a launch or sideways kick in all three modes', () => {
  const race = createRace(
    {
      seed: 1,
      height: course.height,
      length: 1000,
      width: 80,
      surface: () => 'snow',
      obstacles: [{ type: 'rock', x: 0, s: 10, r: 1, h: 0.76 }],
    },
    [{ id: 'a', start: 0 }],
  )
  const mountain = { ...course, alpine: true, free: true, endless: true, limit: 10000 }
  const solo = Object.assign(startFree(0, mountain), approach)
  const timed = Object.assign(createRun(0, course), approach)
  const rush = Object.assign(race.riders[0], approach)
  for (let i = 0; i < 40; i++) {
    stepRace(race, new Map())
    for (let j = 0; j < 2; j++) {
      stepFree(solo, 0, mountain)
      step(timed, 0, course)
      for (const r of [solo, timed]) {
        assert.equal(r.status, 'running')
        assert.ok(r.vy <= 0)
        assert.equal(r.vx, 0)
        if (r.rockTap) assert.equal(r.rockTap.tick, 1)
      }
    }
    assert.equal(rush.fall, 0)
    assert.equal(rush.stats.rocks, 0)
    assert.equal(rush.vy, solo.vy)
    assert.equal(rush.v, solo.v)
    if (!i) {
      assert.ok(rush.v < 12 && rush.v > 11)
      assert.equal(rush.stats.jump, solo.longest)
      assert.equal(rush.stats.jump, approach.flight)
      const frame = { phase: 'race', time: race.time, riders: [rush] }
      const prev = { ...frame, time: 0, riders: [{ ...rush, ...approach, rockGlide: undefined }] }
      const sample = (dt) => {
        const state = between(prev, frame, dt)
        return rockGlideAt(state.riders[0], state.time)
      }
      assert.equal(sample(0), undefined)
      assert.equal(sample(1 / 120).z, rush.rockTap.z)
      assert.notEqual(sample(1 / 60).z, -rush.s)
      assert.equal(rockGlideAt(rush, 0.4), undefined)
    }
  }
  assert.equal(solo.air, 0)
  assert.ok(solo.s > 16 && solo.v > 10)
  assert.equal(solo.rockTap, null)
})

test('Slow crossings stay supported until the tail clears, without a bounce or repeated penalty', () => {
  for (const v of [2, 3, 4, 5, 6, 8, 12]) {
    const r = Object.assign(createRun(0, course), approach, {
      s: 9.4, y: 0.765, air: 0.765, pitch: 0, v, vy: -v * 0.12,
    })
    let taps = 0
    for (let i = 0; i < 190; i++) {
      const y = r.y
      step(r, 0, course)
      if (r.rockTap?.tick === r.tick) taps++
      assert.equal(r.status, 'running')
      assert.ok(r.y <= y && r.vy <= 0)
    }
    assert.equal(taps, 1)
    assert.ok(r.s > 12.6 && r.v > 0)
    assert.equal(r.rockTap, null)
    assert.equal(r.air, 0)
  }
})

test('A real downhill approach clears the trailing edge without a second hit', () => {
  const m = createDescent(893617)
  const r = startFree(1.5, m)
  let glides = 0
  while (r.tick < 3400 && r.status === 'running') {
    // Periodic hops used to be ignored in the air. Keep this glide probe on grounded hops
    // so coyote/buffer forgiveness does not rewrite the approach line.
    stepFree(r, controls(0, 0, r.air === 0 && r.tick % 160 === 27), m)
    const tap = r.rockTap
    if (!tap) continue
    assert.ok(r.vy < 0)
    if (tap.tick !== r.tick) continue
    glides++
    const kept = Math.hypot(r.v, r.vx, r.vy) / Math.hypot(tap.v, tap.vx, tap.vy)
    assert.ok(kept > 0.9 && kept < 0.98)
  }
  assert.equal(glides, 1)
  assert.equal(r.status, 'running')
  assert.ok(r.s > 720)
})

test('Rock faces, hard impacts, wrong edge, shovel and trees still catch', () => {
  for (const patch of [
    { s: 8.1 },
    { vy: -9 },
    { roll: 0.48 },
    { x: 0.74, y: 0.59 },
    { y: 0, air: 0, flight: 0, s: 8 },
    { pitch: -0.73 },
    { tree: true },
  ]) {
    const c = patch.tree ? { ...course, obstacles: [[0, 10, 'pine', 1, 2]] } : course
    const r = Object.assign(createRun(0, c), approach, patch)
    for (let i = 0; i < 25; i++) step(r, 0, c)
    assert.equal(r.status, 'crash', JSON.stringify(patch))
    assert.ok(!r.rockTap)
  }
})

test('Resurfacing reactions follow the finish clock and settle back into the waves', () => {
  const first = { finish: 7240 },
    other = { finish: 7310, fall: 1 }
  const field = [other, first, { finish: null }]
  const at = (r, t) => finishReaction(r, field, t)
  for (const t of [-1, 0, 1, 3]) assert.deepEqual(at(first, t), { lift: 0, roll: 0 })
  assert.ok(at(first, 1.49).lift > at(other, 1.49).lift)
  assert.ok(at(first, 2.32).lift > 0 && at(first, 2.32).lift < at(first, 1.49).lift)
  assert.ok(at(other, 1.49).roll * at(other, 2.32).roll < 0)
})
