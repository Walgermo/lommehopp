import test from 'node:test'
import assert from 'node:assert/strict'
import { createCourse } from '../src/rush/course.js'
import { createRace, stepRace } from '../src/rush/race.js'
import { passSection } from '../src/rush/sections.js'

function cross(kind, x, time, air = 0, v = 30) {
  const course = {
    sections: [{ kind, x: 0, s: 100, width: 4.6, side: 1, phase: 0 }],
  }
  const r = {
    x,
    s: 100,
    v,
    vx: 0,
    vy: 0,
    shock: 0,
    air,
    support: { hx: 0, hs: -0.6 },
  }
  passSection(r, course, 99.8, time)
  return { r, course }
}

test('The seeded race has ten spaced features, each with a route past it', () => {
  for (const seed of [557856, 123456, 893617, 999999]) {
    const c = createCourse(seed)
    assert.deepEqual(c.sections, createCourse(seed).sections)
    assert.equal(c.sections.length, 10)
    assert.equal(c.sections.filter((o) => o.kind === 'gate').length, 5)
    let last = 0
    for (const o of c.sections) {
      assert.ok(o.s - last >= 70)
      last = o.s
      const x = c.line(o.s) - o.side * 4
      for (const obstacle of c.obstacles)
        assert.ok(Math.hypot(x - obstacle.x, o.s - obstacle.s) > obstacle.r + 2)
      for (let t = 0; t < 4; t += 0.1) {
        const r = {
          x,
          s: o.s,
          air: 0,
          v: 30,
          vy: 0,
          vx: 0,
          support: { hx: 0, hs: 0 },
        }
        passSection(r, c, o.s - 0.2, t)
        assert.equal(r.v, o.kind === 'gate' ? 36 : 30)
      }
    }
  }
})

test('Boosts respect width, height and speed limit and cannot be collected twice', () => {
  const { r, course } = cross('gate', 0, 1)
  assert.equal(r.v, 36)
  assert.deepEqual(r.event, { kind: 'gate', time: 1 })
  passSection(r, course, 99.7, 2)
  assert.equal(r.v, 36)
  assert.equal(cross('gate', 4.7, 1).r.v, 30)
  assert.equal(cross('gate', 0, 1, 4.1).r.v, 30)
  assert.equal(cross('gate', 0, 1, 0, 50).r.v, 54)
  assert.equal(cross('gate', 0, 1, 0, 55).r.v, 55)
})

test('Moving hazards follow race time, deflect once and allow airborne clearance', () => {
  for (const [kind, period] of [
    ['buoys', 1.68],
    ['spinner', 1.88],
  ]) {
    const { r, course } = cross(kind, 4.6, 0)
    assert.equal(r.event.kind, kind)
    assert.equal(r.v, 30 * 0.86)
    assert.equal(Math.abs(r.vx), 4.5)
    assert.equal(r.vy, r.support.hs * r.v)
    passSection(r, course, 99.9, 0.01)
    assert.equal(r.v, 30 * 0.86)
    assert.equal(cross(kind, 4.6, Math.PI / (2 * period)).r.event, undefined)
    assert.equal(cross(kind, 4.6, 0, 3.5).r.event, undefined)
  }
  assert.equal(cross('spinner', 0, 1, 2).r.event.kind, 'spinner')
})

test('A centre start reaches the first boost in under three seconds and the cue expires', () => {
  const race = createRace(createCourse(893617), [{ id: 'one', start: 0 }])
  const [r] = race.riders
  const keys = new Map()
  while (!r.event && race.time < 3) stepRace(race, keys)
  assert.equal(r.event?.kind, 'gate')
  assert.ok(r.event.time <= race.time && race.time - r.event.time < 1 / 60)
  for (let i = 0; i < 55; i++) stepRace(race, keys)
  assert.equal(r.event, null)
})

test('Workshop lanes launch, grind once or leave a clear centre at race pace', () => {
  for (const seed of [557856, 123456, 893617, 999999]) {
    const c = createCourse(seed)
    for (const deck of c.decks) {
      const { x, s } = deck.ramp ?? deck
      const race = createRace(c, [{ id: 'one', start: 0 }])
      const [r] = race.riders
      const grade = (c.height(x, s - 0.9) - c.height(x, s - 1)) * 10
      Object.assign(r, {
        x,
        s: s - 1,
        y: c.height(x, s - 1),
        v: 40,
        vy: 40 * grade,
        pitch: Math.atan(grade),
        support: null,
      })
      let ramp = false,
        gap = false,
        grind,
        highest = 0
      const keys = new Map()
      for (let i = 0; i < 110 && r.s < deck.s + deck.length + 10; i++) {
        stepRace(race, keys)
        if (deck.rail && r.support.deck === deck.ramp && !r.air) ramp = true
        if (ramp && r.s > s + 4 && r.s < deck.s && r.air > 0.03) gap = true
        if (r.event?.kind === 'grind') {
          grind ??= r.event
          assert.equal(r.event, grind)
        }
        highest = Math.max(highest, r.air)
      }
      assert.ok(r.s > deck.s + deck.length && !r.fall)
      assert.equal(!!grind, deck.rail)
      if (deck.rail) {
        assert.ok(deck.length >= 33 && r.grindCm > 200)
        assert.ok(gap && grind.points >= 160 && r.stats.style >= grind.points)
      } else assert.ok(highest > 0.45)
      assert.ok(Math.abs(x - c.line(s)) > deck.width / 2 + 1)
    }
  }
})

function onRuler(offset = 0, vx = 0) {
  const course = createCourse(893617)
  const deck = course.decks.find((d) => d.rail)
  const race = createRace(course, [{ id: 'one', start: 0 }])
  const [r] = race.riders
  const hs = deck.levels[2] - deck.levels[1]
  Object.assign(r, {
    x: deck.x + offset,
    s: deck.s + 1,
    y: deck.levels[1],
    v: 36,
    vx,
    vy: hs * 36,
    pitch: Math.atan(hs),
    support: null,
  })
  return { race, r, deck, hs, course }
}

test('Steel preserves the offset, resists sliding and awards only continuous loaded distance', () => {
  const { race, r, deck, hs } = onRuler(0.28)
  const x = r.x
  const energy = () => (r.v ** 2 + r.vx ** 2 + r.vy ** 2) / 2 + 9.81 * r.y
  let before = energy()
  for (let i = 0; i < 24; i++) {
    stepRace(race, new Map())
    assert.equal(r.grind, deck)
    assert.equal(r.x, x)
    assert.equal(r.vx, 0)
    assert.ok(Math.abs(r.vy - hs * r.v) < 1e-6)
    assert.ok(energy() < before)
    before = energy()
    assert.equal(r.lastGrind === deck.s, r.grindCm >= 64)
  }
  assert.equal(r.event.kind, 'grind')
  assert.equal(r.event.points, 160)
})

test('A glancing hit or early jump breaks the grind and the underside cannot catch a skier', () => {
  for (const vx of [0, 5]) {
    const { race, r } = onRuler(0.25, vx)
    stepRace(race, new Map())
    assert.ok(r.grind)
    stepRace(race, new Map([['one', { jump: !vx }]]))
    let left = false,
      returned = false
    const start = r.grindStart
    for (let i = 0; i < 36; i++) {
      stepRace(race, new Map())
      // On a longer ruler there is room to earn a fresh grind after landing.
      assert.equal(r.event?.kind === 'grind', returned && r.grindCm >= 64)
      if (!r.grind) left = true
      else if (left) {
        returned = true
        assert.ok(r.grindStart > start)
      }
    }
    assert.ok(left)
    assert.equal(returned, !vx)
    assert.equal(r.event?.kind === 'grind', !vx)
  }
  const { race, r } = onRuler()
  r.y -= 0.12
  stepRace(race, new Map())
  assert.ok(!r.grind)
  assert.ok(!r.support.deck)
})

test('The rail emits a bounded spark trail only under load and never carves snow', async () => {
  const { Group } = await import('three')
  const { createSnow } = await import('../src/rush/riders-snow.js')
  const { contacts } = await import('../src/rush/snow-bed.js')
  const { race, r, course } = onRuler()
  stepRace(race, new Map())
  assert.deepEqual(contacts(r, course), [])
  const root = new Group()
  const snow = createSnow(root, course)
  const sparks = root.getObjectByName('railSparks')
  for (const [time, patch] of [
    [0, { load: 0 }],
    [0.05, { air: 0.1 }],
    [0.1, { fall: 1 }],
    [0.15, {}],
  ]) {
    const skier = { ...r, ...patch }
    snow.update([skier], [], time, skier)
    assert.equal(sparks.visible, time === 0.15)
  }
  assert.ok(sparks.geometry.instanceCount > 24 && sparks.geometry.instanceCount <= 48)
  assert.ok(sparks.geometry.attributes.flare.isInstancedBufferAttribute)
  assert.ok(sparks.geometry.attributes.particleCenter.isInstancedBufferAttribute)
  assert.equal(sparks.geometry.attributes.uv.count, 4)
  const off = { ...r, grind: null }
  snow.update([off], [], 0.46, off)
  assert.equal(sparks.visible, false)
  snow.dispose()
})
