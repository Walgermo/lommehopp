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

test('All gates offer a standing line and cup prompts have a demonstrated solution after round one', () => {
  for (const hill of venues) {
    for (const level of ['open', 'expert']) {
      const cup = createCup(hill, level)
      const lines = Array.from({ length: 19 }, (_, i) => cup.preview(i + 1))
      for (const [i, line] of lines.entries()) {
        assert.equal(line.gate, i + 1)
        assert.ok(line.cm > 0 && line.total > 0)
        assert.equal(line.frames.length, 0)
        assert.equal(line, cup.preview(i + 1))
      }
      for (const first of [null, ...lines]) {
        const { goal } = cup.jump({}, first)
        if (goal.style) {
          assert.ok(lines.every((line) => line.style >= goal.style))
          assert.equal(goal.need, undefined)
        } else {
          assert.ok(first)
          assert.equal(goal.need, cup.need)
          assert.ok(cup.preview(goal.gate).total >= goal.need)
        }
        const second = lines[9]
        const result = cup.jump(second, second)
        assert.equal(result.total, (first?.total ?? 0) + second.total)
        assert.equal(cup.goal, null)
      }
    }
  }
})

test('Personal cup uses the saved jump on both rounds, even after a new PB', () => {
  const pb = jump(short)
  const ghost = restoreTape(short, JSON.stringify({ start: 0, inputs: pb.inputs }))
  const cup = createCup(short, 'personal', ghost)
  const next = jump(short, 0, 32)
  assert.equal(cup.ghost.total, pb.score.total)
  cup.jump(next.run, next.score)
  assert.equal(cup.ghost.total, pb.score.total)
  const result = cup.jump(next.run, next.score)
  assert.ok(result.total > result.rival)
  assert.equal(result.rival, 2 * pb.score.total)
})

test('Expert rivals have multiple winning gates without a universal input sequence', () => {
  const targets = venues.map((h) => rival(h, 0, true).total + rival(h, 1, true).total)
  const gates = venues.map(() => new Set())
  const best = venues.map(() => 0)
  const attempts = []
  for (let start = -9; start <= 9; start++) {
    for (let hold = 0; hold <= 45; hold++) {
      for (const lift of [0, 1.2, 2.4, 4]) {
        const scores = venues.map((hill, i) => {
          const run = createJump(start, hill)
          while (run.status === 'running') {
            const input = run.took
              ? run.airSteps < hold || run.air < lift
                ? -1
                : 0
              : run.trigger === null && run.s >= EDGE - 1.25
                ? 2
                : 0
            stepJump(run, input)
          }
          const points = jumpScore(run)?.total ?? 0
          if (2 * points > targets[i]) gates[i].add(run.gate)
          best[i] = Math.max(points, best[i])
          return points
        })
        attempts.push(scores)
      }
    }
  }
  assert.ok(gates.every((g) => g.size >= 2))
  // If even the best individual follow-up cannot put a line ahead
  // everywhere, no pair of the sampled inputs can win all three cups.
  const viable = attempts.filter((row) => row.every((score, i) => score + best[i] > targets[i]))
  for (const a of viable) assert.ok(!viable.some((b) => a.every((score, i) => score + b[i] > targets[i])))
})
