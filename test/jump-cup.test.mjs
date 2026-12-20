import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createJump, EDGE, grade, jumpWind, profile, stepJump } from '../src/jump.js'
import { classic, short, ridge, jumpOptions, venues } from '../src/jump-hills.js'
import { jumpScore } from '../src/jump-score.js'
import { createCup, restoreTape, rival, touchdown } from '../src/jump-cup.js'
import { advice, landingGuide } from '../src/jump-ui.js'

function jump(hill, start = 0, hold = 25, lift = false) {
  const run = createJump(start, hill)
  const inputs = []
  let held = 0,
    approach
  while (run.status === 'running' && run.tick < 1800) {
    if (run.took && run.airSteps === 326) approach = { ...run }
    const d = run.took
      ? run.airSteps < hold || (lift && run.air < 2.4)
        ? -1
        : 0
      : run.trigger === null && run.s >= EDGE - 1.25
        ? 2
        : 0
    if (d !== held) inputs.push([run.tick, d])
    held = d === 2 ? 0 : d
    stepJump(run, d)
  }
  return { run, score: jumpScore(run), inputs, approach }
}

test('Only explicit hill launches use local scoring, never server checks, duels or ranked reviews', () => {
  for (const path of [
    '/',
    '/?fri=42&hill=ridge',
    '/?hopp&hill=typo',
    '/hopp/352?cup=1&hill=short',
    '/?hopp&review=12&hill=ridge&cup=1',
  ]) {
    assert.deepEqual(jumpOptions(new URL(path, 'https://local.test')), jumpOptions(null))
  }
  assert.deepEqual(jumpOptions(new URL('https://local.test/?hopp&hill=short&cup=1')), {
    hill: short,
    practice: true,
    cup: true,
  })
  assert.equal(jumpOptions(new URL('https://local.test/?hopp&cup=1')).practice, true)
})

test('Late correction scores better than holding cruise trim. Prediction leaves the scoring run alone', () => {
  const straight = jump(classic)
  const lifted = jump(classic, 0, 25, true)
  assert.deepEqual(
    [straight.run.cm, straight.score.total, lifted.run.cm, lifted.score.total],
    [305, 1019, 304, 1106],
  )
  const saved = structuredClone(straight.approach)
  assert.equal(touchdown(straight.approach).error, straight.run.error)
  assert.equal(landingGuide(straight.approach).good, false)
  assert.deepEqual(straight.approach, saved)
  assert.match(advice(straight.run), /Løft/)
  assert.match(advice(lifted.run), /God vinkel/)
})

test('Each course has a different profile, reproducible wind, aligned slope and viable gate selection', () => {
  assert.equal(new Set(venues.map((h) => jumpWind(EDGE, h).along)).size, 3)
  for (const hill of venues) {
    for (let s = EDGE + 1; s < EDGE + 66; s += 0.78) {
      const derivative = (profile(s + 0.001, hill) - profile(s - 0.001, hill)) / 0.002
      assert.ok(Math.abs(derivative - grade(s, hill)) < 0.0001)
    }
    const standing = []
    for (let gate = -9; gate <= 9; gate++) {
      const { run, score, inputs } = jump(hill, gate)
      if (!score) continue
      assert.equal(run.y, profile(run.s, hill))
      const tape = restoreTape(hill, JSON.stringify({ start: gate, inputs }))
      assert.equal(tape.total, score.total)
      assert.equal(tape.frames.length, run.airSteps + 1)
      standing.push(gate)
    }
    assert.ok(standing.length >= 15)
  }
  assert.equal(restoreTape(short, '{'), null)
  assert.equal(restoreTape(short, '{"start":11,"inputs":[]}'), null)
  assert.ok(jump(short, 0, 32).score.total > jump(short, 0, 25).score.total)
  assert.ok(jump(ridge, 0, 32).score.total < jump(ridge, 0, 25).score.total)
})

test('Two-jump cups carry a precise win target. A crash counts zero and rematches reset both totals', () => {
  for (const hill of venues) {
    const cup = createCup(hill)
    const a = rival(hill, 0),
      b = rival(hill, 1)
    const { run, score } = jump(hill)
    assert.equal(cup.ghost.total, a.total)
    const first = cup.jump(run, score)
    assert.equal(first.need, a.total + b.total - score.total + 1)
    assert.equal(cup.ghost.total, b.total)
    const second = cup.jump(run, score)
    assert.ok(second.consistent)
    assert.equal(second.total, score.total * 2)
    assert.equal(cup.need, null)
    assert.equal(cup.jump({}, null).need, a.total + b.total + 1)
    const afterCrash = cup.jump(run, score)
    assert.equal(afterCrash.total, score.total)
    assert.equal(afterCrash.consistent, false)
  }
})
