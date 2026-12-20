import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRun, step } from '../src/physics.js'
import {
  dailyTrial,
  medal,
  readTrace,
  sample,
  sectorTimes,
  trace,
  trialFrom,
  trialPath,
} from '../src/fjell-lines.js'

function run(x, drive = () => 0) {
  const r = createRun(x),
    frames = []
  while (r.status === 'running') {
    step(r, drive(r.tick))
    frames.push({ ...r })
  }
  return frames
}

test('Fjellside 0.08 cm pins retain adjacent outcomes and classic timings', () => {
  for (const [pin, ms, state] of [
    [0, 6343, 'finished'],
    [1, 6240, 'finished'],
    [2.38, 6240, 'finished'],
    [2.39, 2762, 'crash'],
  ]) {
    const path = trialPath('drop', pin, ms)
    const { event, start, target } = trialFrom(new URL(path, 'https://ski.example'))
    assert.equal(start, pin)
    assert.equal(target, ms)
    const frames = run(start)
    assert.equal(frames.at(-1).status, state)
    assert.equal(frames.at(-1).ms, ms)
    assert.equal(medal(event, frames), state === 'crash' ? 0 : ms === 6343 ? 2 : 3)
  }
  assert.equal(trialFrom(new URL('https://ski.example/duell/6343?fjell=rock')).event, null)
  assert.equal(trialFrom(new URL('https://ski.example/?fjell=gates&pin=-901')).start, 0)
  assert.equal(new Set(['2026-12-01', '2026-12-02', '2026-12-03'].map(dailyTrial)).size, 3)
})

test('The three sector times sum to the classic finish time and compare the same line after storage', () => {
  const a = trace(0, run(0)),
    b = trace(1, run(1))
  assert.deepEqual(a.splits, [2704, 4621, 6343])
  assert.deepEqual(
    sectorTimes(a).map((ms, i) => ms - sectorTimes(b)[i]),
    [50, 56, -3],
  )
  assert.deepEqual(readTrace(JSON.stringify(b), 6240), b)
  assert.equal(readTrace(JSON.stringify(b), 6343), undefined)
  assert.equal(readTrace('invalid', 6240), undefined)
  assert.deepEqual(sample(b, b.ticks, []), b.line.at(-1))
  assert.deepEqual(sample(b, 1, []), b.line[0])
})

test('A steering line clears the gates and only a deliberate jump earns the rock medal', () => {
  const natural = run(0)
  assert.equal(medal('rock', natural), 0)
  assert.equal(medal('gates', natural), 0)
  const gates = run(
    1,
    (tick) =>
      [
        [460, 1],
        [900, -1],
        [1460, 1],
        [1950, -1],
      ].find(([at]) => tick >= at && tick < at + 24)?.[1] || 0,
  )
  assert.equal(medal('gates', gates), 3)
  const jump = run(0, (tick) => (tick === 1710 ? 16 : 0))
  assert.equal(medal('rock', jump), 3)
  assert.equal(medal('gates', jump), 0)
})
