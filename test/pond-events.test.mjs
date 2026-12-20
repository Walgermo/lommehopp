import assert from 'node:assert/strict'
import test from 'node:test'
import { EVENTS, FORMATS, courseRun, gatesFor, step } from '../src/pond/physics.js'
import {
  eventOfDay,
  formatOfDay,
  forkPreview,
  gatePractice,
  gateReport,
  referenceTicks,
  practiceTarget,
  routeOf,
  verifyReplay,
} from '../src/pond/challenge.js'

import { eventDemo as play } from './pond-demo.mjs'

const routes = ['YY', 'BY', 'YB', 'BB']
test('12 days feature each course and event once, while Classic accepts no variants', () => {
  const pairs = new Set()
  for (let day = 10; day < 22; day++) {
    const date = '2026-12-' + day
    pairs.add(eventOfDay(date) + formatOfDay(date))
  }
  assert.equal(pairs.size, 12)
  assert.throws(() => courseRun('classic', 'sprint'))
  assert.throws(() => courseRun('cape', 'unknown'))
})

test('every route can win on every course with all 22 matched input schedules', () => {
  for (const course of EVENTS) {
    for (const format of FORMATS) {
      for (const period of [1, 3, 6, 12]) {
        for (let phase = 0; phase < period; phase++) {
          const scores = routes.map((route, index) => {
            const { run, film } = play(course, format, route, period, phase)
            assert.equal(routeOf(run), route)
            assert.ok(run.success && run.results.every((g) => g.center))
            assert.deepEqual(verifyReplay(course, film, format), run)
            assert.equal(verifyReplay(course, film, 'open'), null)
            if (period === 1) assert.equal(run.exitAt, referenceTicks[course][index])
            return run.score
          })
          const winner = { sprint: 'YY', precision: 'BB' }[format] || format
          const best = scores[routes.indexOf(winner)]
          assert.ok(
            scores.every((s, i) => routes[i] === winner || s < best),
            [course, format, period, phase, scores].join(' '),
          )
        }
      }
    }
  }
})

test('preview and gate advice account for event bonuses, and practice replays exact entry conditions', () => {
  const { run, film } = play('bay', 'BY', 'BY', 1, 0, 1)
  const focus = gateReport(run)[1]
  assert.equal(focus.hit, false)
  const practice = gatePractice(run, film.inputs, focus)
  const p = forkPreview(practice, 1)
  assert.equal(p.blue, 125)
  assert.equal(p.yellow, 0)
  assert.ok(p.seconds > 0)
  assert.equal(forkPreview(practice, 4), null)
  assert.equal(practice.results.length, 1)
  while (!practice.done) {
    const mask = film.inputs.findLast(([tick]) => tick <= practice.tick)[1]
    step(practice, mask)
  }
  assert.deepEqual(practice, run)
})

test('a wrong-colour bullseye gives a recoverable target with a new offset', () => {
  const { run } = play('bay', 'BY', 'YY')
  const rows = gateReport(run)
  const target = practiceTarget(run, rows)
  assert.equal(target.index, 1)
  assert.equal(target.bank, true)
  assert.equal(target.extra, 125)
  assert.equal(rows[1].bank, false)
  assert.equal(target.offset, run.crossings[1] - gatesFor('bay')[1].bank.x)
  const clean = play('bay', 'BY', 'BY').run
  assert.equal(practiceTarget(clean, gateReport(clean)), null)
})
