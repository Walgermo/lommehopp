import assert from 'node:assert/strict'
import test from 'node:test'
import data from '../rig-data.json' with { type: 'json' }
import { fallPose } from '../src/fall.js'
import { gestures } from '../src/park/gestures.js'
import { physicsRig } from '../src/rig.js'
import { landingMotion } from '../src/ski-motion.js'

test('a held grab reaches both knees without folding through the board or stretching the arms', () => {
  for (const [name, mould] of Object.entries(data)) {
    const rig = physicsRig(mould)
    const stretch = gestures(rig)
    for (const lean of [-0.24, 0, 0.24]) {
      for (const tuck of [0, 0.88, 1]) {
        for (const still of [false, true]) {
          const time = 450 / 120
          rig.pose(lean, tuck, time, 0, 1, 1, still ? null : landingMotion(1.5, 10, 0, 1, lean))
          const pre = fallPose(rig)
          stretch(1, tuck, 0, time, { landings: [], grab: 1, spinRate: lean }, still)
          const post = fallPose(rig)
          assert.ok(post.head.y > 0.28, name)
          const axis = pre.hipR.clone().sub(pre.hipL).normalize()
          for (const side of ['L', 'R']) {
            for (const part of ['hip', 'knee', 'ankle']) {
              const id = part + side
              assert.ok(post[id].distanceTo(pre[id]) < 1e-6, name)
            }
            for (const [a, b] of [['shoulder', 'elbow'], ['elbow', 'wrist']]) {
              const span = (p) => p[a + side].distanceTo(p[b + side])
              assert.ok(Math.abs(span(pre) - span(post)) < 1e-6, name)
            }
            const goal = pre['knee' + side].clone().addScaledVector(axis, side === 'L' ? -0.09 : 0.09)
            assert.ok(post['wrist' + side].distanceTo(goal) < 1e-6, name)
          }
        }
      }
    }
  }
})

test('entering, holding and releasing the grab stays continuous when replay seeks backwards', () => {
  for (const [name, mould] of Object.entries(data)) {
    const rig = physicsRig(mould)
    const stretch = gestures(rig)
    function pose(grab) {
      rig.pose(0.24, 1, 4, 0, grab, grab ** 0.75)
      stretch(1, 1, 0, 4, { landings: [], grab, spinRate: 1 }, false)
      return fallPose(rig)
    }
    const values = [0, 1e-6, 0.5, 1 - 1e-6, 1]
    const forward = values.map(pose)
    for (const joint of ['head', 'wristL', 'wristR']) {
      for (const i of [0, 3]) {
        assert.ok(forward[i][joint].distanceTo(forward[i + 1][joint]) < 1e-4, name)
      }
    }
    assert.deepEqual(values.reverse().map(pose), forward.reverse(), name)
  }
})
