import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as T from 'three/webgpu'
import { createRun, EXIT, HZ, DT } from '../src/pond/physics.js'
import { createSpray } from '../src/pond/spray.js'
import { stepWithTrail } from '../src/pond/wake.js'
import { demoMask } from './pond-demo.mjs'

test('a wet tail sheds beads from the snow budget and follows the recorded carve', () => {
  const scene = new T.Scene()
  const reduced = { matches: false }
  const spray = createSpray(scene, { tier: 1, reduced })
  const geo = scene.getObjectByName('pondDroplets').geometry
  const { particleCenter, speed, birth } = geo.attributes
  const duration = HZ / 4
  function exit(turn, cadence) {
    const r = createRun()
    spray.update(r, 0)
    assert.equal(geo.instanceCount, 0, 'rewinding must clear the previous run')
    while (!r.done && (!r.exitAt || r.tick < r.exitAt + duration + 4)) {
      stepWithTrail(r, (demoMask(r) & 3) | (r.s > EXIT - 4 ? turn : 0))
      if (r.tick % cadence === 0) spray.update(r, r.tick * DT)
    }
    spray.update(r, r.tick * DT)
    assert.ok(r.success)
    const rows = Array.from({ length: duration + 5 }, () => ({ count: 0, beads: [] }))
    for (let i = 0; i < geo.instanceCount; i++) {
      const age = Math.ceil(birth.getX(i) * HZ) - r.exitAt
      if (age < 0) continue
      rows[age].count++
      if (birth.getW(i) === 0) rows[age].beads.push([particleCenter.getX(i), speed.getX(i), speed.getZ(i)])
    }
    // Old water particles may be in a different part of the ring.
    for (const row of rows) row.beads.sort(([a], [b]) => a - b)
    return rows
  }
  const straight = exit(0, 1)
  assert.ok(straight.every((row) => row.count === 8), 'no additional particles after exit')
  assert.ok(straight[0].beads.length > straight[duration / 2].beads.length)
  assert.ok(straight[duration / 2].beads.length > 0)
  assert.ok(straight.slice(duration).every((row) => !row.beads.length))
  const left = exit(4, 1)
  assert.deepEqual(exit(4, 8), left, 'skipped replay frames preserve the same release points and speeds')
  assert.ok(left[0].beads.every(([x]) => x < 0))
  assert.ok(exit(8, 1)[0].beads.every(([x]) => x > 0))
  reduced.matches = true
  assert.ok(exit(0, 8).every((row) => row.count < 8))
  spray.dispose()
})
