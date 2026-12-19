import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createDescent, LIMIT, remaining } from '../src/wild.js'
import { startFree, stepFree } from '../src/freeride.js'
import { plateContact, surface } from '../src/contact.js'
import { collision } from '../src/fall.js'
import { createRun, controls, step } from '../src/physics.js'
import { createJump, stepJump, EDGE, grade, profile } from '../src/jump.js'
import { simulateSlide } from '../src/sluff.js'
import { highlights } from '../src/cuts.js'

test('Åpen fjellside gjenskapes ved retur og slutter etter ti aktive minutter', () => {
  const m = createDescent(123456),
    first = structuredClone(m.chunk(-1, 4))
  for (let j = 2; j < 57; j++) m.focus(172 * j, 194 * j)
  assert.deepEqual(first, m.chunk(-1, 4))
  assert.deepEqual(first.shoots, [])
  assert.equal(m.width(1450), Infinity)
  assert.equal(remaining(0), 600)
  assert.equal(remaining(LIMIT - 1), 1)
  assert.equal(remaining(LIMIT), 0)
  // Test the full clock in a collision-free control run on the same height field.
  const open = { ...m, focus: () => {}, obstacles: [], shoots: [] }
  const r = startFree(0, open)
  while (r.status === 'running' && r.tick <= LIMIT) stepFree(r, 0, open)
  assert.equal(r.tick, LIMIT)
  assert.equal(r.status, 'finished')
  assert.ok(r.s > 10000 && Number.isFinite(r.y))
})
test('Turen holder seg over tregrensen og byr på åpne skuldre og bratte stup', () => {
  for (const seed of [123456, 100000, 999999]) {
    const m = createDescent(seed)
    let rocks = 0
    for (let j = 0; j < 200; j += 3) {
      m.focus(77 * j - 20, 168 * j)
      assert.ok(m.obstacles.every((o) => o[2] === 'rock'))
      assert.equal(m.trees.length + m.shoots.length, 0)
      rocks += m.obstacles.length
    }
    assert.ok(rocks > 0)
    for (const x of [-150, 0, 150]) {
      const grade = (m.height(x, 100) - m.height(x, 2000)) / 1900
      assert.ok(grade > 0.59 && grade < 0.73)
      const angles = Array.from({ length: 2000 }, (_, s) => -m.slope(x, s)[1])
      assert.ok(angles.some((slope) => slope < 0.4))
      assert.ok(angles.some((slope) => slope > 1.4))
    }
  }
})
test('Liten sats krever kontakt, og gir ikke ny impuls i lufta', () => {
  const a = createRun()
  while (a.tick < 196) step(a, 0)
  assert.equal(a.air, 0)
  step(a, controls(0, 0, true))
  assert.ok(a.air > 0)
  const b = structuredClone(a)
  step(a, controls(0, 0, true))
  step(b, 0)
  assert.equal(a.hopTick, b.hopTick)
  assert.equal(a.vy, b.vy)
  assert.equal(a.y, b.y)
  assert.equal(a.air, b.air)
})
test('En god sats løfter skien før kanten og overfører farten kontinuerlig', () => {
  const a = createJump(0)
  while (a.s < EDGE - 1.25) stepJump(a)
  stepJump(a, 2)
  let prev
  while (!a.took) {
    prev = { ...a }
    stepJump(a)
    assert.ok(a.pitch >= Math.atan(grade(EDGE)) - 1e-6)
  }
  assert.ok(prev.y > profile(prev.s) + 0.05)
  assert.ok(prev.vy > 0)
  assert.ok(Math.abs(prev.vy - a.vy) < 0.05)
  assert.ok(a.quality > 0.98)
})
test('Steinens krone, skrå kant og fri passasje har forskjellige kontaktutfall', () => {
  const rock = [0, 0, 'rock', 1, 1]
  const m = { obstacles: [rock], height: () => 0 }
  const rider = { x: 0, s: 0, y: 0.755, pitch: 0, yaw: 0, roll: 0, v: 14, vx: 0, vy: -6, status: 'crash' }
  const head = plateContact(rider, m)
  assert.ok(head.ny > 0.97)
  const edge = plateContact({ ...rider, x: 0.85, y: 0.47 }, m)
  assert.ok(edge.nx > 0.5 && edge.ny > 0.4)
  const hit = collision({ ...rider, contact: edge }, m)
  assert.ok(hit.dynamic && hit.speed > hit.impact && hit.point)
  assert.equal(plateContact({ ...rider, y: 0.96 }, m), undefined)
  const flank = surface(rock, 0, -0.97, 0, 0, 0.04)
  assert.ok(flank.nx < -0.9 && flank.ny < 0.3)
})
test('Snøslipp og film bygger på lagrede hendelser og kan spilles identisk om igjen', () => {
  const m = createDescent(123456),
    r = startFree(0, m),
    frames = []
  while (r.status === 'running') {
    stepFree(r, 0, m)
    frames.push({ ...r })
  }
  const slide = frames.find((f) => f.slide).slide
  const a = simulateSlide(slide, m),
    b = simulateSlide(slide, m)
  a.seek(50)
  b.seek(20)
  b.seek(50)
  assert.deepEqual(a.snow, b.snow)
  assert.ok(a.snow.some((p) => p.s > slide.s && p.mass > 1))
  const cuts = highlights(frames, m)
  assert.ok(cuts.some((c) => c.shot === 'sluff'))
  assert.ok(cuts.some((c) => c.shot === 'flight'))
  const macro = cuts.find((c) => c.shot === 'macro')
  assert.ok(macro && frames.slice(macro.from, macro.to).every((f) => !f.air))
  assert.equal(cuts.at(-1).to, r.tick - 1)
})
