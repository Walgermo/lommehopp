import test from 'node:test'
import assert from 'node:assert/strict'
import { createPondWake, stepWithTrail, TRAIL_TICKS } from '../src/pond/wake.js'
import { createWaveFieldCPU, pondWaveGrid } from '../src/gpu/wave-field.js'
import { createRun, GATES, ENTRY, HZ } from '../src/pond/physics.js'

function probe() {
  const calls = []
  const field = {
    disturb(...values) {
      calls.push(values)
    },
    step() {
      field.steps++
    },
    upload() {
      field.uploads++
    },
    steps: 0,
    uploads: 0,
  }
  const wake = createPondWake(field)
  const r = { ...createRun(), entryAt: 2, v: 19 }
  function advance(s, x = 0) {
    r.tick += 2
    Object.assign(r, { s, x })
    const gate = GATES[r.results.length]
    if (gate && s >= gate.s) {
      r.crossings.push(x)
      r.results.push({ tick: r.tick, hit: Math.abs(x - gate.x) <= gate.half })
    }
    wake.update(r)
  }
  return { field, calls, r, wake, advance }
}

test('water and all cones are motionless before entry and after a reset', () => {
  const { wake, field, calls } = probe()
  const run = createRun()
  const rest = structuredClone(wake.buoys)
  while (!run.entryAt) {
    stepWithTrail(run, 1)
    if (!run.entryAt) {
      wake.update(run)
      assert.equal(run.trail, undefined)
    }
  }
  assert.deepEqual(wake.buoys, rest)
  assert.equal(field.steps, 0)
  assert.equal(field.uploads, 0)
  assert.equal(calls.length, 0)
  while (run.s < 70) {
    stepWithTrail(run, 0)
    wake.update(run)
  }
  assert.ok(calls.some(([x, s, radius]) => x === 0 && Math.abs(ENTRY - s) < 0.4 && radius > 1))
  assert.notDeepEqual(wake.buoys, rest)
  const count = calls.length
  wake.update(run)
  assert.equal(calls.length, count, 'holding the same frame cannot inject another impulse')
  wake.clear()
  assert.deepEqual(wake.buoys, rest)
})

test('opposite leans mirror the force and foam at the two ski edges', () => {
  function edges(roll) {
    const { r, calls, advance } = probe()
    r.roll = roll
    advance(ENTRY)
    return calls.slice(-2)
  }
  const left = edges(0.25)
  const right = edges(-0.25)
  assert.ok(left[0][0] < 0 && left[1][0] > 0)
  assert.ok(left[0][3] > 2 * left[1][3])
  assert.ok(left[0][4] > 2 * left[1][4])
  assert.deepEqual(left[0].slice(1), right[1].slice(1))
  assert.deepEqual(left[1].slice(1), right[0].slice(1))
})

test('a direct hit moves one buoy and the rebound starts at its moving center', () => {
  const { wake, advance, calls } = probe()
  const { x, half, s } = GATES[0]
  const [far, near, next] = wake.buoys
  for (let i = 0; i <= 5; i++) advance(s + i / 3, x + half)
  assert.ok(near.x > near.home + 0.5)
  assert.ok(near.tilt < 0 && near.front > 0)
  const [cx, cs, , force] = calls.at(-1)
  assert.equal(cx, near.x)
  assert.equal(cs, s)
  assert.ok(force < 0)
  assert.equal(far.x, far.home)
  assert.equal(far.lift, 0)
  assert.ok(far.front < 0)
  assert.equal(next.arrival, Infinity)
})

test('a passing wake reaches a nearby buoy later and leaves no permanent ripple', () => {
  const { wake, advance } = probe()
  const near = wake.buoys[1]
  advance(near.s)
  assert.ok(near.arrival > 2)
  assert.equal(near.lift, 0)
  for (let i = 1; i < 10; i++) advance(near.s + i / 3)
  assert.ok(near.front > 0 && near.lift !== 0)
  assert.equal(near.x, near.home)
  for (let i = 10; i < HZ; i++) advance(near.s + i / 3)
  assert.equal(near.lift, 0)
  assert.ok(near.front < 0)
})

test('a crash sends a spreading crest and foam outside the ski track on every tier', () => {
  for (const tier of [0, 1, 2]) {
    const grid = pondWaveGrid(tier)
    const field = createWaveFieldCPU(grid)
    const wake = createPondWake(field)
    const run = createRun()
    function extent() {
      const row = Math.round((run.s - grid.entry) * grid.ds)
      let radius = 0
      for (let i = 0; i < grid.cols; i++) {
        const k = 4 * (row * grid.cols + i)
        const data = field.map.image.data
        if (Math.abs(data[k] - 128) > 3 || data[k + 3] > 12)
          radius = Math.max(radius, Math.abs(i / grid.dx - grid.width / 2))
      }
      return radius
    }
    while (!run.crashAt || run.tick < run.crashAt + 8) {
      stepWithTrail(run, run.phase === 'snow' || run.tick >= 510 ? 1 : 0)
      wake.update(run)
      assert.ok(run.tick < 800)
    }
    const early = extent()
    for (let i = 0; i < HZ / 2; i++) {
      stepWithTrail(run, 0)
      wake.update(run)
    }
    assert.ok(extent() > early + 1, 'splash stays localized to the moving wavefront')
    field.map.dispose()
  }
})

test('gate feedback follows the scored crossing at every draw rate and on a direct seek', () => {
  function play(interval, stop) {
    const { wake, calls } = probe()
    const r = createRun()
    while (r.tick < 500) {
      stepWithTrail(r, r.phase === 'snow' ? 1 : r.tick >= 442 && r.tick < stop ? 4 : 0)
      if (r.tick >= 396 && r.tick % interval === 0) wake.update(r)
    }
    wake.update(r)
    assert.equal(r.trail.length, TRAIL_TICKS)
    return { buoy: wake.buoys[1], result: r.results[0], score: r.score, calls }
  }

  // One extra steering tick takes the ski just inside the same gate.
  for (const stop of [457, 458]) {
    const single = play(1, stop)
    const hit = stop === 458
    assert.equal(single.result.hit, hit)
    assert.equal(single.buoy.arrival, single.result.tick)
    assert.equal(single.buoy.x > single.buoy.home, hit)
    assert.equal(single.buoy.tilt < 0, hit)
    if (!hit) {
      assert.equal(single.result.tick, 493)
      assert.equal(single.score, 243)
    }
    for (const interval of [2, 4, 7, TRAIL_TICKS]) assert.deepEqual(play(interval, stop), single)
    assert.deepEqual(play(Infinity, stop).buoy, single.buoy)
  }
})
