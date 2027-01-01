import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three/webgpu'
import { fragmentGeometry } from '../src/gpu/fragment-geometry.js'

test('Both chip sizes have closed, outward faces within the full Extreme mesh budget', () => {
  let triangles = 0
  for (const large of [true, false]) {
    const g = fragmentGeometry(large)
    const index = g.index.array
    const edges = new Map()
    for (let i = 0; i < index.length; i += 3) {
      const ids = index.slice(i, i + 3)
      const [a, b, c] = Array.from(ids, (id) =>
        new T.Vector3().fromBufferAttribute(g.attributes.position, id),
      )
      assert.ok(b.sub(a).cross(c.sub(a)).dot(a) > 0)
      for (let j = 0; j < 3; j++) {
        const key = [ids[j], ids[(j + 1) % 3]].sort((a, b) => a - b).join(',')
        edges.set(key, (edges.get(key) ?? 0) + 1)
      }
    }
    for (const count of edges.values()) assert.equal(count, 2)
    triangles += (index.length / 3) * (large ? 400000 : 1200000)
  }
  assert.ok(triangles <= 20000000)
})

test('An off-camera break stays eligible when its fragments enter the shot or the replay seeks back', async () => {
  // Allocate a small debug pool without a GPU. Inspect dispatch counts
  // while a camera looking down -Z tracks a hit behind the skier.
  globalThis.location = new URL('https://example.org/hytta.html?debug=1&debris=16')
  const { fracture } = await import('../src/krasj/hytta/fracture.js')
  const { OBJECTS } = await import('../src/krasj/hytta/layout.js')
  const scene = new T.Scene()
  const camera = new T.PerspectiveCamera(60, 1, 0.1, 100)
  camera.coordinateSystem = T.WebGPUCoordinateSystem
  camera.updateProjectionMatrix()
  camera.position.set(0, 1, -22)
  camera.updateMatrixWorld()
  const calls = []
  const renderer = {
    compute(kernels, dispatch) {
      assert.deepEqual(dispatch, [1, 1, 1])
      calls.push(kernels.map((kernel) => kernel.workgroupSize[0] * dispatch[0]))
      for (const { geometry } of scene.children) {
        assert.deepEqual([...geometry.indirect.array], [geometry.index.count, 0, 0, 0, 0])
        assert.equal(geometry.indirect.version, calls.length)
      }
    },
  }
  const update = fracture(
    { scene, camera, renderer, rider: new T.Object3D() },
    () => new T.NodeMaterial(),
    [{ x: 0, z: 1, a: 0, p: 0, h: 1, r: 0, q: 0 }],
    { wood: [new T.Color()] },
  )
  const { id } = OBJECTS.find((o) => o.material === 'wood')
  const events = [{ id, tick: 0, x: 0, y: 1, s: 21, vx: 0, vy: 0, v: 8 }]
  update({ events, tick: 1 })
  assert.deepEqual(calls, [])
  update({ events, tick: 25 })
  assert.deepEqual(calls, [[64, 192]])
  update({ events, tick: 1 })
  assert.ok(scene.children.every((mesh) => !mesh.visible))
  update({ events, tick: 25 })
  assert.deepEqual(calls, [[64, 192], [64, 192]])
})
