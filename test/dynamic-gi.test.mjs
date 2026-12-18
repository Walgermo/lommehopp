import test from 'node:test'
import assert from 'node:assert/strict'
import { emaPatch, makeDynamicGi } from '../src/gpu/dynamic-gi.js'
import * as T from 'three/webgpu'

test('EMA warms with a snap then blends toward live patches', () => {
  const dst = [0, 0, 0, 0]
  const src = [1, 2, 3, 4]
  emaPatch(dst, src, 0.25, false)
  assert.deepEqual(dst, [1, 2, 3, 4])
  emaPatch(dst, [5, 2, 3, 4], 0.25, true)
  assert.ok(Math.abs(dst[0] - 2) < 1e-9)
  assert.equal(dst[1], 2)
})

test('Dead patches decay faster than live ones (light-off / door cut)', () => {
  const live = [0, 1, 0, 2]
  const dead = [0, 1, 0, 0]
  const a = [0, 1, 0, 2]
  const b = [0, 1, 0, 2]
  emaPatch(a, dead, 0.25, true)
  emaPatch(b, live, 0.25, true)
  // a.w should drop more in one step than b would rise from a lower base.
  assert.ok(a[3] < 2 * (1 - 0.25))
  assert.equal(b[3], 2)
})

test('makeDynamicGi aims lamp→snow patches and samples bounce on CPU', () => {
  const lamp = new T.SpotLight(0xfff3db, 100, 55, 0.585, 0.74, 2)
  lamp.position.set(0, 2.2, 0)
  lamp.target.position.set(0, 0, -4)
  lamp.target.updateMatrixWorld()
  const terrain = {
    height: () => 0,
    slope: () => [0, 0],
  }
  const gi = makeDynamicGi(lamp, terrain, { temporal: 0.35 })
  gi.aim()
  assert.ok(gi.stats.aims === 1)
  assert.ok(gi.stats.aimMs >= 0)
  assert.ok(gi.stats.activePatches >= 1)
  const near = gi.sampleBounceCpu(0, 0.05, -3)
  const far = gi.sampleBounceCpu(40, 0.05, -40)
  assert.ok(near > far, `expected near bounce ${near} > far ${far}`)
  assert.ok(near > 0)
})
