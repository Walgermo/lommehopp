import test from 'node:test'
import assert from 'node:assert/strict'
import { ROWS, SKI_EDGE, trackRows } from '../src/track-rows.js'
import { tracks } from '../src/tracks.js'
import { raceTerrain } from '../src/finish.js'
import { createRun, step } from '../src/physics.js'

const ny = 105
function ride(until = Infinity) {
  const rows = trackRows(ny)
  const draw = tracks([], 162, ny, raceTerrain, rows)
  const r = createRun(0),
    frames = []
  while (r.status === 'running' && r.s < until) {
    step(r, 0)
    frames.push({ ...r })
  }
  draw(r, frames, 0)
  return { rows, r, frames, draw }
}
const record = (rows, id) => {
  const i = (id % ROWS) * 4
  return rows.data[i + 3] === id + 1 ? rows.data.subarray(i, i + 4) : null
}

test('The shaded track lies on the path the ski actually took', () => {
  const { rows, frames } = ride()
  let checked = 0
  for (let id = 5; id < 1000; id++) {
    const row = record(rows, id)
    if (!row) continue
    const s = id * rows.spacing
    // The shovel cuts the track, up to 1.18 units ahead of the binding.
    const near = frames.filter((f) => Math.abs(f.s - s) < 1.6)
    const gap = Math.min(...near.map((f) => Math.abs(f.x - row[0])))
    assert.ok(gap < 0.12, `row ${id} is ${gap} off the path`)
    assert.equal(row[2], Math.fround(SKI_EDGE))
    checked++
  }
  assert.ok(checked > 200)
})

test('No track is drawn under a ski in the air', () => {
  const { rows, frames } = ride()
  const inAir = frames.filter((f) => f.air > 0.5)
  assert.ok(inAir.length > 50)
  for (const f of inAir) assert.equal(record(rows, Math.round(f.s / rows.spacing)), null)
})

test('The track ends at the shovel, and a restart clears it', () => {
  const { rows, r, draw } = ride(20)
  assert.ok(rows.head.value > r.s + 0.9 && rows.head.value < r.s + 1.3)
  assert.ok(record(rows, Math.ceil(rows.head.value / rows.spacing)))
  draw({ ...createRun(0), tick: 0 }, [], 0)
  assert.ok(rows.data.every((v) => v === 0))
})
