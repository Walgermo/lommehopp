import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three/webgpu'
import { computeVertexNormals } from '../src/gpu/fast-normals.js'

function rippled(seed) {
  const g = new T.PlaneGeometry(1.3, 0.7, 32, 16)
  const p = g.attributes.position
  let s = seed
  const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647) * 2 - 1
  for (let i = 0; i < p.count; i++)
    p.setXYZ(i, p.getX(i) + 0.03 * rand(), p.getY(i) + 0.02 * rand(), 0.2 * rand())
  return g
}

test('normals match three bit for bit', () => {
  for (const seed of [1, 7, 4242]) {
    const ours = rippled(seed)
    const theirs = ours.clone()
    // Stale normals must not leak into the result.
    ours.attributes.normal.array.fill(5)
    computeVertexNormals(ours)
    theirs.computeVertexNormals()
    assert.deepEqual(ours.attributes.normal.array, theirs.attributes.normal.array)
  }
})

test('falls back to three for non-indexed geometry', () => {
  const g = rippled(3).toNonIndexed()
  const reference = g.clone()
  computeVertexNormals(g)
  reference.computeVertexNormals()
  assert.deepEqual(g.attributes.normal.array, reference.attributes.normal.array)
})

test('flags the attribute for upload', () => {
  const g = rippled(9)
  const before = g.attributes.normal.version
  computeVertexNormals(g)
  assert.ok(g.attributes.normal.version > before)
})
