import test from 'node:test'
import assert from 'node:assert/strict'
import { forkBonus, startFree, stepFree } from '../src/freeride.js'
import { createDescent } from '../src/wild.js'
import { keepLines, recordLine, rewind, pathIndex } from '../src/fri-practice.js'
import { recordSnowFrame } from '../src/edge-spray.js'

const input = (tick, side) => (tick >= 360 && tick < 570 ? side : 0)
function ride(m, side) {
  const run = startFree(side * 9, m)
  const frames = []
  while (run.status === 'running' && run.s < 155) {
    stepFree(run, input(run.tick, side), m)
    frames.push(recordSnowFrame(run, frames.at(-1), 0))
  }
  return frames
}

test('Both fork exits award once, v4 physics and the centre remain unchanged', () => {
  const current = createDescent(794401),
    archived = createDescent(794401, 4)
  for (const side of [-1, 0, 1]) {
    const frames = ride(current, side)
    const old = ride(archived, side)
    const result = frames.at(-1)
    assert.equal(result.line, side ? current.wind * side : 0)
    assert.equal(result.s, old.at(-1).s)
    assert.equal(result.points - old.at(-1).points, side ? forkBonus : 0)
    assert.equal(frames.filter((f) => f.tick === f.exitTick).length, Math.abs(side))
    assert.equal(old.at(-1).exitTick, undefined)
  }
})

test('Short manual hop chains pay less in v5 while the original score remains reproducible', () => {
  const points = [4, 5].map((version) => {
    const m = createDescent(794401, version)
    const r = startFree(0, m)
    while (r.status === 'running' && r.tick < 1748) stepFree(r, r.s >= 124 && r.tick % 152 === 0 ? 16 : 0, m)
    return r.points
  })
  assert.deepEqual(points, [513, 426])
})

test('Fork practice restores the same score and physics before the first turn', () => {
  const m = createDescent(794401)
  const frames = ride(m, -1)
  for (const anchor of ['fork', 'move', 'start']) {
    const { run, prefix } = rewind(frames, m, -9, anchor)
    if (anchor === 'fork') assert.ok(run.tick > 0 && run.tick < 360)
    while (run.tick < frames.length) {
      stepFree(run, input(run.tick, -1), m)
      prefix.push(recordSnowFrame(run, prefix.at(-1), 0))
    }
    assert.deepEqual(prefix.at(-1), frames.at(-1))
  }
})

test('Ghost book keeps the best of all three lines per mountain and compares by distance', () => {
  let data = '{'
  const store = {
    getItem: () => data,
    setItem: (_, value) => {
      data = value
    },
  }
  const m = createDescent(794401)
  for (const side of [-1, 0, 1]) {
    const frames = ride(m, side),
      rec = recordLine(frames)
    assert.equal(rec.splits[0], frames.find((f) => f.s >= 125).points)
    const i = pathIndex(rec.path, 125)
    assert.ok(rec.path[2 * i + 1] >= 1250 && rec.path[2 * i - 1] < 1250)
    keepLines(store, m, rec)
  }
  const late = recordLine(ride(m, 1))
  keepLines(store, { ...m, seed: 123456 }, late)
  const saved = keepLines(store, m, { ...late, score: 0 })
  assert.equal(saved.length, 3)
  assert.equal(saved.find((r) => r.line === late.line).score, late.score)
  for (const seed of [123457, 123458]) keepLines(store, { ...m, seed }, late)
  assert.deepEqual(
    JSON.parse(data).map((r) => r.seed),
    [123458, 123457, m.seed],
  )
})
