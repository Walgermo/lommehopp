import { slideAt, runoutTime } from '../src/finish.js'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createJump, stepJump, EDGE, HILL, profile, styleMarks, jumpWind, jumpField } from '../src/jump.js'
import { collision } from '../src/fall.js'
function fly(start, sats = Infinity, trim = 0) {
  const r = createJump(start)
  while (r.status === 'running' && r.tick < 3600) {
    const dir = r.took
      ? Math.abs(r.angle) < Math.abs(trim)
        ? Math.sign(trim)
        : 0
      : r.s >= sats * HILL && r.trigger === null
        ? 2
        : 0
    stepJump(r, dir)
  }
  assert.notEqual(r.status, 'running')
  assert.ok(r.cm > 0 && r.cm < 480)
  assert.equal(r.cm, Math.round(8 * (r.s - EDGE)))
  assert.equal(r.y, profile(r.s))
  return r
}
test('Et godt timet fraspark gir mer lengde. Riktig vinkel gir ytterligere løft', () => {
  const glide = fly(0),
    good = fly(0, 62.9),
    trim = fly(0, 62.9, -0.37)
  assert.equal(trim.status, 'finished')
  assert.ok(glide.cm < good.cm && good.cm < trim.cm && trim.cm > 288)
  assert.deepEqual(trim, fly(0, 62.9, -0.37))
  assert.ok(fly(0, 62.9, -1).cm < trim.cm)
  assert.ok(fly(9).cm > fly(-9).cm)
})
test('Alle 19 startbommer gir muligheter til å lande og falle', () => {
  const results = []
  for (let gate = -9; gate <= 9; gate++) {
    assert.equal(fly(gate).status, 'finished')
    for (const press of [52, 59, 63, 65, Infinity]) {
      for (const trim of [-0.9, -0.57, -0.37, 0, 0.31, 0.77]) results.push(fly(gate, press, trim))
    }
  }
  const valid = results.filter((r) => r.status === 'finished')
  const crashes = results.filter((r) => r.status === 'crash')
  assert.ok(crashes.every((r) => collision(r)?.separate))
  assert.ok(crashes.length >= 19)
  console.log(
    JSON.stringify({
      attempts: results.length,
      standing: valid.length,
      bestCm: Math.max(...valid.map((r) => r.cm)),
    }),
  )
})

test('Vind og stil følger hoppet, uavhengig av klokke eller bildefrekvens', () => {
  const launch = jumpWind(EDGE)
  assert.ok(launch.along < 0 && jumpWind(EDGE + 32).along > 0)
  assert.deepEqual(jumpWind(0), launch)
  const glider = fly(0),
    controlled = fly(0, 62.9, -0.37)
  assert.ok(Math.abs(controlled.x) > 0.001)
  assert.ok(styleMarks(controlled).total > styleMarks(glider).total)
  assert.deepEqual(styleMarks(controlled), styleMarks(fly(0, 62.9, -0.37)))
  assert.equal(styleMarks({ ...controlled, status: 'crash' }), null)
  const { takeoff, flight, landing, total } = styleMarks(controlled)
  assert.equal(takeoff + flight + landing, total)
  assert.ok(Number.isInteger(total * 2) && total <= 20)
})

test('Unnarennet flater ut før sladden, stopper og endrer aldri lengde eller stil', () => {
  for (let gate = -9; gate <= 9; gate++) {
    const f = fly(gate),
      saved = structuredClone(f)
    const first = slideAt(f, runoutTime(0.72), jumpField)
    assert.ok(first.s > f.s && first.v > 0)
    const end = slideAt(f, runoutTime(7), jumpField)
    assert.ok(end.s > EDGE + 142 * HILL && end.stoppedFor > 0.36)
    assert.equal(end.v, 0)
    assert.equal(end.y, profile(end.s))
    assert.equal(end.cm, f.cm)
    assert.deepEqual(styleMarks(end), styleMarks(f))
    assert.deepEqual(f, saved)
  }
})

import { distancePoints, jumpScore, judgeStyle } from '../src/jump-score.js'
test('K3, fem dommere og vind gir etterprøvbare tideler uten tilfeldigheter', () => {
  assert.equal(distancePoints(300), 600)
  assert.equal(distancePoints(290), 570)
  assert.equal(distancePoints(310), 630)
  assert.equal(judgeStyle({ takeoff: 5, flight: 5, landing: 10 }).style, 600)
  const r = fly(0, 62.9, -0.37)
  const summary = jumpScore(r)
  assert.equal(summary.marks.length, 5)
  const sorted = summary.marks.toSorted((a, b) => a - b)
  assert.equal(summary.style, sorted[1] + sorted[2] + sorted[3])
  assert.equal(new Set(summary.dropped).size, 2)
  assert.equal(summary.total, summary.distance + summary.style + summary.wind)
  assert.equal(jumpScore({ ...r, headwind: 0, tailwind: 0 }).wind, 0)
  assert.equal(jumpScore({ ...r, headwind: -r.airSteps, tailwind: 0 }).wind, -18)
  assert.equal(jumpScore({ ...r, headwind: 0, tailwind: r.airSteps }).wind, 24)
  assert.equal(jumpScore({ ...r, status: 'crash' }), null)
})
