import assert from 'node:assert/strict'
import test from 'node:test'
import data from '../rig-data.json' with { type: 'json' }
import { recordSnowFrame } from '../src/edge-spray.js'
import { physicsRig } from '../src/rig.js'
import { fallPose } from '../src/fall.js'
import { createRun, step, slope } from '../src/physics.js'
import { createDescent } from '../src/wild.js'
import { startFree, stepFree } from '../src/freeride.js'
import { approachPitch, compression, landingClearance, landingPitch, landingStroke, skiLift, skiLoad } from '../src/ski-motion.js'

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

test('the shovel clears both unsteered approaches and the rider meets the grounded pitch without a snap', () => {
  for (const seed of [0, 123456]) {
    const hill = seed && createDescent(seed)
    const r = seed ? startFree(0, hill) : createRun()
    const touchdown = seed ? 860 : 874
    const sample = (f) => approachPitch(f, ...(hill ? hill.slope : slope)(f.x, f.s))
    const approach = []
    while (r.tick < touchdown && r.status === 'running') {
      if (seed) stepFree(r, 0, hill)
      else step(r)
      if (r.tick >= touchdown - 12) approach.push(recordSnowFrame(r))
    }
    const air = approach.at(-2)
    const hit = approach.at(-1)
    assert.equal(hit.air, 0)
    assert.equal(sample(hit), 0)
    const [dx, ds] = (hill ? hill.slope : slope)(air.x, air.s)
    const incline = Math.atan(dx * Math.sin(air.yaw) + ds * Math.cos(air.yaw))
    const gap = (pitch) => air.air + 0.028 - landingClearance(pitch, incline)
    assert.ok(gap(air.pitch) < -0.18)
    assert.ok(gap(air.pitch + sample(air)) > -0.01)
    const landing = 0.16 * hit.pitch + 0.84 * incline
    const poses = approach.slice(0, -1).map((f) => f.pitch + sample(Object.freeze(f)))
    assert.ok(Math.abs(poses.at(-1) - landing) < 0.02)
    for (let i = 1; i < poses.length; i++) assert.ok(Math.abs(poses[i] - poses[i - 1]) < 0.06)
    assert.deepEqual(approach.slice(0, -1).reverse().map((f) => f.pitch + sample(f)), poses.reverse())
  }
})

test('only an approaching end turns toward snow, preserving trim, launch and rock clearance', () => {
  const r = { air: 0.1, flight: 5, yaw: 0, pitch: -0.3, trim: 0, v: 10, vx: 0, vy: -5 }
  assert.ok(approachPitch(r, 0, 0) > 0)
  assert.ok(approachPitch({ ...r, pitch: 0.3 }, 0, 0) < 0)
  assert.ok(approachPitch({ ...r, trim: 0.2 }, 0, 0) > approachPitch(r, 0, 0))
  assert.equal(approachPitch({ ...r, yaw: Math.PI / 2 }, Math.tan(r.pitch), 0), 0)
  assert.equal(approachPitch(r, 0, -0.5), 0)
  for (const change of [
    { air: 0 }, { air: 2 }, { flight: 0 }, { vy: 1 }, { rockTap: {} },
    { flight: undefined }, { vx: undefined }, { trim: NaN }, { pitch: Infinity },
  ])
    assert.equal(approachPitch({ ...r, ...change }, 0, 0), 0)
})

test('a steep trimmed landing crosses the clearance limit smoothly in either direction', () => {
  for (const side of [-1, 1]) {
    const r = { flight: 12, yaw: 0, pitch: side * 1.1, trim: side * 0.34, v: 10, vx: 0, vy: -12 }
    const sample = (air) => approachPitch({ ...r, air }, 0, 0)
    assert.equal(sample(1.8001), 0)
    assert.equal(sample(1.8), 0)
    assert.ok(Math.abs(sample(1.7999)) < 1e-6)
    assert.equal(Math.sign(sample(0.05)), -side)
    assert.equal(sample(0), 0)
  }
})
