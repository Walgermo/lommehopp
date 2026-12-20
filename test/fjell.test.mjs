import assert from 'node:assert/strict'
import { test } from 'node:test'
import { playRival, rivals } from '../src/fjell-rivals.js'
import { createRun, step } from '../src/physics.js'
import {
  dailyTrial,
  dailyLayout,
  layouts,
  rockClearance,
  rock,
  crossing,
  passed,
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

test('Rock hop only lights when a tap clears the bar on all six audit lines', () => {
  let oldCues = 0,
    oldMisses = 0,
    clears = 0
  for (const start of [0, 1, -1, 2, 2.38, 1.5]) {
    const r = createRun(start)
    while (r.s < 228) step(r)
    while (r.s < 245) {
      const before = { ...r }
      const now = rockClearance(r)
      assert.deepEqual(r, before)
      const actual = { ...r }
      step(actual, 16)
      assert.equal(rockClearance(actual), false)
      let prev
      while (actual.s < rock.s && actual.status === 'running') {
        prev = { s: actual.s, x: actual.x, air: actual.air, tick: actual.tick, hopLaunch: actual.hopLaunch }
        step(actual, 0)
      }
      const cleared = passed(rock, crossing([prev, actual], rock.s))
      assert.equal(now, cleared, start + ' / ' + r.tick)
      if (now) clears++
      if (r.s >= 229 && r.s <= 240) {
        oldCues++
        if (!cleared) oldMisses++
      }
      step(r)
    }
  }
  assert.deepEqual([oldCues, oldMisses, clears], [373, 166, 236])
})

test('Rotating slalom layouts preserve links and each trial has two distinct gold lines', () => {
  const days = ['2026-12-01', '2026-12-04', '2026-12-07']
  assert.equal(new Set(days.map(dailyLayout)).size, 3)
  for (const [name, tapes] of Object.entries(rivals)) {
    const event = layouts[name] ? 'gates' : name
    const layout = event === 'gates' ? name : 'original'
    const tracks = tapes.map((tape) => {
      const frames = Array.from(playRival(tape))
      const ms = frames.at(-1).ms
      const url = new URL(trialPath(event, tape[0], ms, layout), 'https://ski.example')
      assert.deepEqual(trialFrom(url), { event, layout, start: tape[0], target: ms })
      assert.equal(medal(event, frames, layout), 3)
      if (layout !== 'original') assert.equal(medal(event, frames), 0)
      return frames
    })
    assert.ok(tracks[0].some(({ x }, i) => Math.abs(x - tracks[1][i]?.x) > 1))
  }
  assert.equal(trialFrom(new URL('https://ski.example/?fjell=gates&layout=constructor')).layout, 'original')
})
