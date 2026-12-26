import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRun, step, controls, skiBase, brush, shoots, slope } from '../src/physics.js'
import { impactBed } from '../src/impact.js'

test('A hollow supports the ends, a convex crest carries the binding', () => {
  const hill = skiBase(0, 0, 0, 0, (x, s) => -0.15 * s * s + 0.13 * x)
  const valley = skiBase(0, 0, 0, 0, (x, s) => 0.15 * s * s + 0.13 * x)
  assert.ok(hill.gaps[0] > 0.08 && hill.gaps[4] > 0.08 && hill.gaps[2] < 0.001)
  assert.ok(valley.gaps[2] > 0.08 && valley.gaps[0] < 0.001 && valley.gaps[4] < 0.001)
  assert.ok(Math.abs(hill.hx - 0.13) < 0.00001)
  assert.ok(slope(0, 0)[1] < -0.7)
})
test('No mark before impact, different prints from plate and head, reset removes both', () => {
  const field = impactBed({ ice: (x) => (x > 2 ? 1 : 0), powder: () => 0.65, height: () => 0 })
  const point = (x, metal = false) => ({
    pos: { x, y: 0.1, z: 0 },
    metal,
    contact: true,
    radius: metal ? 0.039 : 0.19,
    impact: 5,
    n: { x: 0, y: 1, z: 0 },
    v: { x: 1, z: 0 },
    inv: 1,
  })
  field.reset(0, 0)
  field.step({ head: { ...point(0), contact: false } })
  assert.equal(field.level(0, 0), 0)
  field.step({ head: point(0), tipL: point(-1, true), knee: point(3) })
  assert.ok(field.level(0, 0) < field.level(-1, 0) && field.level(-1, 0) < 0)
  assert.ok(field.level(0, 0) < 4 * field.level(3, 0))
  assert.ok(field.level(0.36, 0) > 0)
  field.reset()
  assert.ok(field.pixels.every((n) => !n))
})
test('Light contact bends a twig, harder contact breaks it and costs kinetic energy', () => {
  const b = shoots[0]
  function hit(v) {
    const r = { ...createRun(), x: b.x + 0.8 * b.side * b.length, s: b.s, y: b.ty - 0.66, v }
    brush(r, b.s - 1)
    assert.equal(r.brushes.length, 1)
    assert.ok(r.v < v && r.v > 0)
    return r.brushes[0].broken
  }
  assert.equal(hit(1), false)
  assert.equal(hit(28), true)
})
test('Air controls change attitude and touchdown without a lateral teleport', () => {
  const r = createRun()
  while ((r.s < 20 || r.air < 0.24) && r.status === 'running') step(r)
  assert.equal(r.status, 'running')
  const high = structuredClone(r),
    low = structuredClone(r)
  for (let i = 0; i < 32; i++) {
    step(high, controls(1, 1))
    step(low, controls(-1, -1))
  }
  assert.ok(high.pitch > low.pitch && high.bank < low.bank)
  assert.ok(Math.abs(high.x - low.x) < 0.06)
  for (const q of [high, low]) {
    while (q.air && q.status === 'running') step(q)
    assert.ok(q.touchdown > 0)
  }
  assert.notEqual(high.touchdown, low.touchdown)
})
test('Airborne falls beyond the first impact map leave a continuous replayable trail without altering scoring', () => {
  const terrain = { ice: () => 0, powder: () => 0.65, height: (x, s) => -s }
  const field = impactBed(terrain)
  const fixed = impactBed(terrain, null, false)
  assert.equal(fixed.pixels, null)
  const depth = (x, z) => {
    const i = Math.round((x - field.x0) / field.cell)
    const j = Math.round((z - field.z0) / field.cell)
    return field.pixels[2 * (j * field.N + i)]
  }
  function replay() {
    const n = { x: 0, y: Math.SQRT1_2, z: -Math.SQRT1_2 }
    field.reset(400, -12345)
    fixed.reset(400, -12345)
    function move(x, z, contact) {
      // The sphere touches uphill of its centre on a 45 degree slope.
      const pos = { x, y: z + n.y * 0.19 + (contact ? 0 : 1), z: z + n.z * 0.19 }
      const belly = { pos, n, radius: 0.19, v: { x: 0, z: -8 }, inv: 0.5, impact: 3, contact }
      field.follow(pos)
      field.step({ belly })
      fixed.step({ belly })
      assert.equal(field.level(x, z), fixed.level(x, z))
    }
    move(400, -12345, true)
    const first = depth(400, -12345)
    assert.ok(first > 0)
    move(409, -12349, false)
    assert.equal(depth(400, -12345), first)
    move(410, -12375, false)
    assert.ok(field.pixels.every((v) => !v))
    move(410, -12376, true)
    const hit = depth(410, -12376)
    assert.ok(hit > 0)
    move(401, -12384, true)
    assert.equal(depth(410, -12376), hit)
    assert.ok(depth(401, -12384) > 0)
    assert.equal(field.level(400, -12345), fixed.level(400, -12345))
    return field.pixels.slice()
  }
  assert.deepEqual(replay(), replay())
})
