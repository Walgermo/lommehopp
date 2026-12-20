import assert from 'node:assert/strict'
import test from 'node:test'
import {
  BANK_BONUS,
  EVENTS,
  GATES,
  MAX_TICKS,
  SWEET,
  courseRun,
  gatesFor,
  step,
} from '../src/pond/physics.js'
import { advanceGoals, eventOfDay, gateReport, verifyReplay } from '../src/pond/challenge.js'
import { createPondWake } from '../src/pond/wake.js'
import { demoMask } from './pond-demo.mjs'

function play(course, driver) {
  const run = courseRun(course)
  let previous = 0
  const inputs = []
  while (!run.done && run.tick < MAX_TICKS) {
    const mask = driver(run)
    if (previous !== mask) inputs.push([run.tick, mask])
    previous = mask
    step(run, mask)
  }
  const film = { inputs, ticks: run.tick, score: run.score, course }
  assert.deepEqual(verifyReplay(course, film), run)
  return { run, film }
}

function route(bank) {
  return (r) => {
    if (r.phase !== 'water') return demoMask(r)
    const gate = gatesFor(r.course)[r.results.length]
    const target = bank && gate?.bank ? gate.bank : gate
    const dx = (target?.x ?? 0) - r.x - r.vx * 0.16
    return (dx > 0.18 ? 8 : dx < -0.18 ? 4 : 0) | (r.target - r.trim > SWEET / 2 ? 2 : 0)
  }
}

test('daily courses have two reachable routes with matching replay and comparable totals', () => {
  const days = ['2026-12-31', '2027-01-01', '2027-01-02'].map(eventOfDay)
  assert.deepEqual(new Set(days), new Set(EVENTS))
  assert.equal(eventOfDay('2027-01-03'), days[0])
  for (const course of EVENTS) {
    const close = play(course, route(false)).run
    const wide = play(course, route(true)).run
    assert.ok(close.success && wide.success)
    assert.equal(gateReport(wide).filter((g) => g.bank && g.center).length, 2)
    assert.equal(close.gatePoints, 2500)
    assert.equal(wide.gatePoints, 2500 + 2 * BANK_BONUS)
    assert.ok(close.finishPoints > wide.finishPoints)
    assert.ok(Math.abs(close.score - wide.score) < close.score * 0.05)
  }
})

test('local films validate ticks, inputs, layout and total before replay', () => {
  const { film } = play('bay', route(true))
  assert.equal(verifyReplay('classic', film), null)
  assert.equal(verifyReplay('bay', { ...film, ticks: film.ticks + 1 }), null)
  assert.equal(verifyReplay('bay', { ...film, score: film.score + 1 }), null)
  for (const item of [[0, 1], [film.ticks, 0], [film.ticks - 1, 16], null]) {
    assert.equal(verifyReplay('bay', { ...film, inputs: [...film.inputs, item] }), null)
  }
})

test('gate coaching uses ski centre at crossing, restores the chain and shows ghost differences', () => {
  const perfect = play('classic', demoMask).run
  const miss = play('classic', (r) => (r.results.length === 2 ? demoMask(r) & 3 : demoMask(r))).run
  const edge = play('classic', (r) =>
    r.phase === 'water' && !r.results.length ? (r.x + 0.16 * r.vx > -1.6 ? 4 : 0) : demoMask(r),
  ).run
  assert.deepEqual([perfect.score, miss.score, edge.score], [5149, 3909, 5051])
  const g = gateReport(miss, perfect)[2]
  assert.equal(g.extra, 1250)
  assert.equal(g.delta, -500)
  const wide = gateReport(edge, perfect)[0]
  assert.equal(wide.extra, 100)
  assert.equal(Math.round(wide.offset * 80), 92)
})

test('a crossing, five centres and a win against a ghost on another layout earn three goals', () => {
  const splash = play('classic', () => 0).run
  const crossing = play('classic', (r) => demoMask(r) & 3).run
  const clean = play('classic', demoMask).run
  const a = play('bay', route(false)).run
  const b = play('bay', route(true)).run
  assert.deepEqual(advanceGoals({}, splash), {})
  const first = advanceGoals({}, crossing)
  assert.deepEqual(first, { crossed: true })
  const second = advanceGoals(first, clean, crossing)
  assert.deepEqual(second, { crossed: true, clean: 'classic' })
  assert.deepEqual(advanceGoals(second, clean, crossing), second)
  assert.deepEqual(advanceGoals(second, a, a), second)
  assert.deepEqual(advanceGoals(second, b, a), { ...second, beaten: true })
})

test('course change moves both sets of cones without disturbing the water', () => {
  const wake = createPondWake({})
  for (const key of [...EVENTS, 'classic']) {
    wake.update(courseRun(key))
    const layout = gatesFor(key)
    assert.equal(wake.buoys.length, key === 'classic' ? GATES.length * 2 : 14)
    for (const b of wake.buoys) {
      const gate = b.bank ? layout[b.index].bank : layout[b.index]
      assert.equal(b.x, gate.x + b.side * gate.half)
      assert.equal(b.lift, 0)
    }
  }
})
