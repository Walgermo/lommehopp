import assert from 'node:assert/strict'
import test from 'node:test'
import data from '../rig-data.json' with { type: 'json' }
import { recordSnowFrame } from '../src/edge-spray.js'
import { physicsRig } from '../src/rig.js'
import { fallPose } from '../src/fall.js'
import { compression, landingClearance, landingPitch, landingStroke, skiLift, skiLoad } from '../src/ski-motion.js'

test('every mould compresses at the hips, keeps its boots planted and hands off the original fall pose', () => {
  for (const [name, description] of Object.entries(data)) {
    const rig = physicsRig(description)
    const pose = (...pressure) => {
      rig.pose(0, 0, 13, 0.45, ...pressure)
      return fallPose(rig)
    }
    const idle = pose()
    const loaded = pose(1, 0.8)
    const lag = pose(1, 0.1)
    assert.ok(loaded.hipL.y < idle.hipL.y - 0.03, name)
    assert.ok(loaded.kneeL.z < idle.kneeL.z - 0.01, name)
    assert.ok(loaded.wristR.distanceTo(lag.wristR) > 0.01, name)
    assert.deepEqual(loaded.hipR, lag.hipR)
    for (const side of ['L', 'R']) {
      const ankle = 'ankle' + side
      assert.ok(loaded[ankle].distanceTo(idle[ankle]) < 1e-6)
      for (const [a, b] of [['hip', 'knee'], ['knee', 'ankle'], ['shoulder', 'elbow'], ['elbow', 'wrist']]) {
        const span = (p) => p[a + side].distanceTo(p[b + side])
        assert.ok(Math.abs(span(loaded) - span(idle)) < 1e-6, name)
      }
    }
    // Lean is an ankle-centred rotation of the leg pair. The boots stay
    // planted even as the shins tilt inside their cuffs.
    rig.pose(0.65, 0, 13, 0.45, 1)
    const carve = fallPose(rig)
    for (const key of ['ankleL', 'ankleR']) assert.ok(carve[key].distanceTo(idle[key]) < 1e-6)
    assert.deepEqual(loaded, pose(1, 0.8))
    assert.deepEqual(idle, pose())
  }
})

test('Hoppbakke shows both sides of each scoring threshold and clears the lower contact', () => {
  for (const incline of [-0.61, -0.32, 0]) {
    for (const error of [-0.246, -0.244, 0.244, 0.246]) {
      const pitch = incline + error
      assert.equal(landingPitch(pitch, incline, 0, null), pitch)
      assert.equal(landingPitch(incline, incline, error, 0), pitch)
      const lift = landingClearance(pitch, incline)
      const gap = (s) => lift + s * (Math.sin(pitch) - Math.tan(incline) * Math.cos(pitch))
      assert.ok(Math.abs(gap(error > 0 ? -1.06 : 1.33)) < 1e-8)
      assert.ok(gap(error > 0 ? 1.33 : -1.06) > 0)
      assert.equal(landingPitch(incline, incline, error, 0.1), incline)
    }
  }
})

test('replays retain curvature without holding the solver and the ski unloads in flight', () => {
  for (const side of [-1, 1]) {
    const end = side < 0 ? 0.05 : 0
    const r = { support: { gaps: [end, end, 0.017, 0.017, end, end] } }
    const frame = recordSnowFrame(r)
    assert.equal(frame.support, null)
    assert.equal(skiLoad(frame, 0), skiLoad(r, 0))
    assert.equal(Math.sign(skiLoad(frame, 0)), side)
    assert.equal(skiLoad({ ...frame, air: 1 }, 1), 0)
  }
  assert.equal(skiLift(0.4), 0)
  assert.ok(skiLift(-1.59) > skiLift(1.06))
  assert.ok(skiLift(-1.59) < 0.041)
})

test('stroke peaks after contact and released Fjordrush riders lose the load', () => {
  const load = { shock: 0.78, load: 4 }
  assert.equal(compression(load), 1)
  for (const state of [{ grind: true }, { onDeck: true }, { air: 0.1 }, { fall: 1 }, { finish: 0 }, { skim: true }])
    assert.equal(compression({ ...load, ...state }), 0)
  assert.equal(landingStroke(1, 0), 0)
  assert.equal(landingStroke(1, 0.061), 1)
  assert.ok(landingStroke(1, 0.3) < 0.1)
})
