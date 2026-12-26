import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Scene } from 'three/webgpu'
import { granules } from '../src/granules.js'
import { lowBranches } from '../src/twigs.js'

test('Empty snow frames leave matrices untouched until a particle returns', () => {
  const scene = new Scene()
  const crumbs = granules(scene, { height: () => 0 }, { value: 1 })
  const [mesh] = scene.children
  const version = mesh.instanceMatrix.version
  for (let i = 0; i < 150; i++) crumbs.draw(i / 60)
  assert.equal(mesh.count, 0)
  assert.equal(mesh.visible, false)
  assert.equal(mesh.instanceMatrix.version, version)
  for (const t of [3, 5]) {
    crumbs.emit(t, 1, 0, 0, 1, 0, t, 0.05, 0.01, [0, 1, 0])
    const before = mesh.instanceMatrix.version
    crumbs.draw(t)
    assert.equal(mesh.count, 1)
    assert.equal(mesh.visible, true)
    assert.equal(mesh.instanceMatrix.version, before + 1)
    assert.equal(mesh.instanceMatrix.array[12], t)
    crumbs.draw(t + 1.5)
    assert.equal(mesh.count, 0)
    assert.equal(mesh.visible, false)
    assert.equal(mesh.instanceMatrix.version, before + 1)
  }
})

test('Branch meshes resume uploads individually when the skier returns', () => {
  const scene = new Scene()
  const shoots = [{ id: 1, x: 0, y: 1, s: 60, ty: 1, length: 1, root: 0.2, side: 1 }]
  const draw = lowBranches(scene, true, { height: () => 0, shoots })
  const state = () => scene.children.map((m) => {
    assert.equal(m.visible, m.count > 0)
    return [m.count, m.instanceMatrix.version]
  })
  draw({ tick: 0, s: 0, brushes: [] }, 0)
  assert.deepEqual(state(), [[0, 0], [0, 0], [0, 0]])
  draw({ tick: 0, s: 60, brushes: [{ id: 1, tick: 0 }] }, 1)
  assert.deepEqual(state(), [[1, 1], [1, 1], [0, 0]])
  draw({ tick: 0, s: 80, brushes: [] }, 0)
  assert.deepEqual(state(), [[0, 1], [0, 1], [0, 0]])
  draw({ tick: 0, s: 60, brushes: [] }, 0)
  assert.deepEqual(state(), [[1, 2], [1, 2], [1, 1]])
})
