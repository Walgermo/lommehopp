import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { column, extraColumns } from '../src/strip.js'
import { tracks } from '../src/tracks.js'
import { span, dx, eject, row, width } from '../src/flow.js'
import { raceTerrain } from '../src/finish.js'
import { createRun, step } from '../src/physics.js'

test('Eject berms sit outside the ski planform', () => {
  const a = row(0, 0, 0, new Float32Array(width), 0, -0.3)
  eject(a, 1, 0.02, 20, 0.4)
  eject(a, -1, 0.02, 20, 0.4)
  for (let i = 0; i < width; i++) {
    if (a.m[i] <= 0) continue
    assert.ok(Math.abs(i - span) * dx >= 0.24, `berm cell ${i} too close to centre`)
  }
})

test('Track mesh under the skis stays at or below the compressed bed', () => {
  const nx = extraColumns + 138,
    ny = 105
  const parts = []
  for (let i = 10; i <= 12; i++) {
    const g = new T.PlaneGeometry(1, 1, nx, ny)
    const p = g.attributes.position
    g.setAttribute('color', new T.BufferAttribute(new Float32Array(p.count * 3), 3))
    for (let k = 0; k < p.count; k++) {
      const s = 42 * (i - 1 + Math.floor(k / (nx + 1)) / ny)
      const x = column(k % (nx + 1), nx, false)
      p.setXYZ(k, x, raceTerrain.height(x, s), -s)
    }
    parts[i] = { geometry: g }
  }
  const draw = tracks(parts, nx, ny, raceTerrain)
  const frames = []
  const r = createRun(0)
  while (r.status === 'running') {
    step(r, 0)
    frames.push({ ...r })
  }
  draw(r, frames, 3.2)
  const skiHalf = 0.2
  let checked = 0
  for (let i = 10; i <= 12; i++) {
    const g = parts[i].geometry
    const marked = g.userData.trackRows
    if (!marked?.size) continue
    const p = g.attributes.position
    for (const [j, mid] of marked) {
      const offset = j * (nx + 1) + mid - span
      for (let k = 0; k < width; k++) {
        const across = Math.abs(k - span) * dx
        if (across >= skiHalf) continue
        const y = p.getY(offset + k)
        const base = raceTerrain.height(p.getX(offset + k), -p.getZ(offset + k))
        assert.ok(y <= base + 0.002, `raised snow under ski at row ${j} cell ${k}`)
        checked++
      }
    }
  }
  assert.ok(checked > 40)
})

test('Settling a seam row updates only positions and preserves both copies through a seek', () => {
  const nx = extraColumns + 90,
    ny = 75
  const parts = []
  for (let i = 1; i <= 2; i++) {
    const g = new T.PlaneGeometry(1, 1, nx, ny)
    const p = g.attributes.position
    g.setAttribute('color', new T.BufferAttribute(new Float32Array(p.count * 3), 3))
    for (let k = 0; k < p.count; k++) {
      const s = 42 * (i - 1 + Math.floor(k / (nx + 1)) / ny)
      const x = column(k % (nx + 1), nx, false)
      p.setXYZ(k, x, raceTerrain.height(x, s), -s)
    }
    parts[i] = { geometry: g }
  }
  const draw = tracks(parts, nx, ny, raceTerrain)
  const frames = Array.from({ length: 4 }, (_, i) => ({
    ...createRun(0),
    tick: i + 1,
    x: 0,
    s: 42 - 1.18 + i * 0.05 - 0.03,
    pitch: 0,
    yaw: 0,
    air: 0,
    sink: 0.04,
    shock: 0,
    v: 15,
    throwL: 0.02,
    throwR: 0.02,
  }))
  const [left, right] = parts.slice(1).map(({ geometry }) => geometry.attributes)
  const seam = (attrs, name) => {
    const start = (attrs === left ? ny : 0) * (nx + 1) * 3
    return attrs[name].array.slice(start, start + (nx + 1) * 3)
  }
  const original = seam(left, 'normal')
  draw(frames[1], frames, 0)
  const initial = seam(left, 'position')
  const surface = [left.normal, right.normal, left.color, right.color]
  const versions = surface.map((attr) => attr.version)
  assert.ok(versions.every((version) => version > 0))
  assert.notDeepEqual(seam(left, 'normal'), original)
  draw(frames[3], frames, 0)
  const moving = seam(left, 'position')
  assert.notDeepEqual(moving, initial)
  assert.deepEqual(
    surface.map((attr) => attr.version),
    versions,
  )
  for (const name of ['normal', 'color', 'position']) assert.deepEqual(seam(left, name), seam(right, name))
  draw(frames[1], frames, 0)
  assert.deepEqual(seam(left, 'position'), initial)
  draw({ tick: 0 }, frames, 0)
  assert.deepEqual(seam(left, 'normal'), original)

  // Rewind while the row is still moving, change the load, then let it settle.
  const heavy = frames.map((f) => ({ ...f, throwL: 0.09, sink: 0.08 }))
  draw(heavy[3], heavy, 0)
  assert.notDeepEqual(seam(left, 'position'), moving)
  draw(heavy[3], heavy, 1.3)
  draw({ tick: 0 }, frames, 0)
  draw(frames[3], frames, 0)
  assert.deepEqual(seam(left, 'position'), moving)
  assert.deepEqual(seam(right, 'position'), moving)
})
