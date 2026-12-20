import assert from 'node:assert/strict'
import test from 'node:test'
import { PerspectiveCamera, Vector3 } from 'three/webgpu'
import { finishGateLayout } from '../src/diorama-scale.js'
import { finishAzimuth } from '../src/finish-camera.js'
import { gate, height, LENGTH } from '../src/physics.js'

test('Fjellside clears the helmet and suit past either post on the slow-motion approach', () => {
  const { posts } = finishGateLayout()
  for (const side of [1, -1]) {
    const post = posts[side > 0 ? 0 : 1]
    for (const aspect of [16 / 9, 390 / 844]) {
      const radius = aspect > 1 ? 6.1 : 4.1
      const setback = Math.hypot(radius, 4.6)
      const desired = Math.atan2(radius, 4.6)
      for (const offset of [0, 3, 6, 8, 9.5]) {
        for (let run = 6; run >= 0; run -= 0.25) {
          const x = gate - offset * side
          const s = LENGTH - run
          const y = height(x, s)
          const a = finishAzimuth(x, s, side, setback, desired)
          const camera = new PerspectiveCamera(60, aspect, 0.08, 5700)
          camera.position.set(x + setback * Math.sin(a) * side, y + 1.49, -s + setback * Math.cos(a))
          camera.lookAt(x, y + 0.58, -s - 1)
          camera.updateMatrixWorld()
          const edge = new Vector3(post.x + 0.31 * side, post.ground + 1.2, -LENGTH - 0.35).project(camera)
          for (const z of [-0.6, 0, 0.6]) {
            const rider = new Vector3(x - 0.3 * side, y + 1.2, -s + z).project(camera)
            assert.ok((rider.x - edge.x) * side * aspect > 0.04, [side, aspect, offset, run, z].join(' '))
          }
        }
      }
    }
  }
})
