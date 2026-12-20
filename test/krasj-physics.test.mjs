import test from 'node:test'
import assert from 'node:assert/strict'
import { createRun, step, MAX_TICKS, HZ, kickWindow } from '../src/krasj/physics.js'
import { LENGTH, WIDTH, OBJECTS, HOUSES, RAMPS, height } from '../src/krasj/layout.js'

function run(input, watch) {
  const r = createRun()
  while (!r.done && r.tick < MAX_TICKS) {
    step(r, input(r))
    watch?.(r)
  }
  assert.equal(r.s, LENGTH)
  assert.equal(r.done, true)
  assert.equal(r.hits, r.events.length)
  assert.equal(
    r.score,
    r.events.reduce((total, event) => total + event.points, 0),
  )
  assert.equal(r.secondary, r.events.filter((event) => event.secondary).length)
  assert.equal(r.hits, new Set(r.events.map((event) => event.id)).size)
  return r
}

// A player taps left or right to intercept each alley. No position edits
// or analog inputs. The server and replay receive only sparse mask changes.
function route(r) {
  const targets = [0, 11, -2, -11, 0, 9, 0]
  const i = [28, 97, 153, 196, 244, 286, LENGTH].findIndex((s) => r.s < s)
  const dx = targets[i] - r.x - r.vx / 8
  return 1 | (dx > 0.6 ? 8 : dx < -0.6 ? 4 : 0)
}

test('Krasj rewards crossing between lanes and reproduces the exact score and event stream', () => {
  const inputs = []
  const r = run((state) => {
    const mask = route(state)
    if (mask !== state.lastMask) inputs.push([state.tick, mask])
    return mask
  })
  assert.ok(r.score > run(() => 1).score)
  assert.ok(r.events.some((e) => e.switchBonus > 0))
  assert.ok(r.bestCombo >= 13)
  assert.ok(r.events.some((e) => e.multiplier === 4))
  let i = 0,
    held = 0
  const replay = run(({ tick }) => {
    if (inputs[i]?.[0] === tick) held = inputs[i++][1]
    return held
  })
  assert.deepEqual(r, replay)
  step(replay, 31)
  assert.deepEqual(r, replay)
})

test('Storefront impacts reach the tables and leave through the opposite window', () => {
  const lodge = HOUSES.find((h) => h.kind === 'lodge')
  const r = run(() => 0)
  const inside = r.events.filter((e) => e.s >= lodge.s && e.s <= lodge.s + lodge.d)
  assert.equal(inside[0].s, lodge.s)
  assert.equal(OBJECTS[inside[0].id].kind, 'glass')
  assert.ok(inside.some((e) => e.s === lodge.s + lodge.d && OBJECTS[e.id].kind === 'glass'))
  assert.ok(inside.some((e) => OBJECTS[e.id].kind === 'table'))
  assert.ok(inside.some((e) => e.secondary))
  assert.ok(inside.every((e) => Math.abs(e.x - lodge.x) < lodge.w / 2))
})

test('Cascades have a physical cause and the bell needs direct contact', () => {
  const r = run(() => 0)
  const bell = r.events.find((event) => OBJECTS[event.id].kind === 'bell')
  assert.ok(bell)
  assert.equal(bell.secondary, false)
  assert.equal(bell.launches.length, 2)
  for (const hit of r.events) {
    if (!hit.secondary) continue
    assert.ok(
      r.events.some(
        (prior) =>
          prior.tick < hit.tick && prior.launches.some((shot) => shot.id === hit.id && shot.tick === hit.tick),
      ),
    )
    assert.equal(hit.switchBonus, 0)
  }
})

test('Crash kick is edge-triggered, extends the chain once, steers through a spin and recharges', () => {
  const r = createRun()
  while (!r.hits && !r.done) step(r, 0)
  assert.ok(r.tumbling && kickWindow(r))
  const expires = r.expires,
    speed = r.v
  step(r, 16 | 8)
  assert.ok(r.v > speed && r.vx > 0)
  assert.ok(r.expires > expires)
  const at = r.kickAt
  assert.equal(r.kick, 0)
  while (!r.done) step(r, 16)
  assert.equal(r.kickAt, at)
  assert.equal(r.kick, 1)
  const jump = createRun()
  step(jump, 16)
  assert.ok(jump.air > 0 && jump.jumpAt === 1)
  for (let n = 0; n < 30; n++) step(jump, 16)
  assert.equal(jump.kick, 1)
})

test('The cafe ramp launches the skier above the snow and through a window', () => {
  const ramp = RAMPS[0]
  let heightAtDoor = 0
  const r = run(
    (state) => {
      const dx = ramp.x - state.x - state.vx / 8
      return dx > 0.6 ? 8 : dx < -0.6 ? 4 : 0
    },
    (state) => {
      if (state.events.at(-1)?.tick === state.tick && state.events.at(-1).s === ramp.s + ramp.d + 2)
        heightAtDoor = state.air
    },
  )
  assert.ok(heightAtDoor > 1 && heightAtDoor < 4)
  assert.ok(r.events.some((e) => OBJECTS[e.id].kind === 'cake'))
})

test('Both extreme steers, tuck, braking and mixed control sequences remain bounded', () => {
  const straight = run(() => 0)
  assert.ok(straight.tick / HZ > 16 && straight.tick / HZ < 22)
  assert.ok(run(() => 1).tick < straight.tick)
  assert.ok(run(() => 2).tick > straight.tick)
  for (let seed = 0; seed < 12; seed++) {
    let input = seed
    let lastY = height(0)
    run(
      (r) => {
        if (seed < 2) return seed ? 4 : 8
        if (r.tick % 23 === 0) input = Math.imul(input, 1664525) + 1013904223
        return input >>> 27
      },
      (r) => {
        assert.ok(r.air >= 0 && r.y >= height(r.s) && Math.abs(r.x) <= WIDTH)
        assert.ok(r.y - lastY < 0.3)
        assert.ok(r.kick >= 0 && r.kick <= 1 && r.chain >= 0 && r.chain <= 1)
        lastY = r.y
      },
    )
  }
})

test('Timing a kick on the way to the first lodge charges its impact without scoring for the key alone', () => {
  const r = createRun()
  while (r.s < 68) step(r, 1)
  const entering = r.score
  step(r, 17)
  step(r, 1)
  step(r, 17)
  assert.equal(r.score, entering)
  assert.equal(r.kickAt, r.tick)
  while (r.s < 79) step(r, 1)
  const pane = r.events.find((e) => OBJECTS[e.id].kind === 'glass')
  assert.ok(pane?.charged)
  assert.ok(pane.points > OBJECTS[pane.id].points)
})

test('Each opening has a competitive route to the bell using only steering, tuck and kick', () => {
  function race(first, second, third) {
    let steer = 0
    return run((r) => {
      const aim = r.s < 98 ? first : r.s < 195 ? second : r.s < 284 ? third : 0
      if (r.tick % 9 === 0) {
        const error = aim - r.x - r.vx * 0.11
        steer = Math.abs(error) < 0.65 ? 0 : error < 0 ? 4 : 8
      }
      return 1 | steer | (r.kick >= 1 && kickWindow(r) ? 16 : 0)
    })
  }
  const lines = [race(-11, 0, -11), race(0, 11, 11), race(11, 0, 0)]
  const best = Math.max(...lines.map((r) => r.score))
  const straight = run(() => 1)
  for (const r of lines) {
    assert.ok(r.events.some((e) => OBJECTS[e.id].kind === 'bell'))
    assert.ok(r.score > 2 * straight.score)
    assert.ok(r.score > 0.85 * best, 'one opening is falling too far behind the other two')
  }
})
