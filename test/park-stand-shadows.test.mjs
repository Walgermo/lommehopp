import test from 'node:test'
import assert from 'node:assert/strict'
import { spectators } from '../src/park/spectators.js'
import { stands } from '../src/park/crowd.js'

test('each landing casts from the same visible and animated spectator batch', () => {
  for (const compact of [false, true]) {
    const batches = []
    const pose = spectators({ add: (m) => batches.push(m) }, compact, () => 0)
    assert.equal(batches.length, stands.length)
    for (const [i, start] of stands.entries()) {
      const mesh = batches[i]
      const show = (s) => {
        pose({ s, results: [] }, 0, false)
        return batches.filter((m) => m.visible && m.castShadow)
      }
      assert.equal(mesh.receiveShadow, true)
      for (const pass of [[-33.001, -32.999, 62.999, 63.001], [63.001, 62.999, -32.999, -33.001]]) {
        for (const offset of pass) {
          const casters = show(start + offset)
          assert.equal(casters.length, offset > -33 && offset < 63 ? 1 : 0)
          if (casters.length) assert.equal(casters[0], mesh)
        }
      }
      show(start)
      const rest = mesh.instanceMatrix.array.slice()
      show(start + 5)
      assert.notDeepEqual(mesh.instanceMatrix.array, rest)
      show(start)
      assert.deepEqual(mesh.instanceMatrix.array, rest)
    }
  }
})
