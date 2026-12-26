import assert from 'node:assert/strict'
import test from 'node:test'
import data from '../rig-data.json' with { type: 'json' }
import { physicsRig } from '../src/rig.js'
import { fallPose } from '../src/fall.js'
import { createJump, jumpField, stepJump, styleMarks } from '../src/jump.js'
import { createRun, slope, step, HZ } from '../src/park/physics.js'
import { jumpGlide, jumpSettle, landingFlex, landingMotion, landingStroke, skiLift, takeoffFlex } from '../src/ski-motion.js'

test('camera, helmet, shoulders and knees anticipate real low, clean, switch and missed landings in order', () => {
  for (const mode of ['low', 'clean', 'switch', 'miss']) {
    const jump = mode === 'low'
    const r = jump ? createJump(-9) : createRun()
    const first = {}
    let previous
    while (jump ? r.status === 'running' : !r.results.length) {
      if (jump) stepJump(r)
      else if (mode === 'switch') step(r, r.flight < 0.41 ? 4 : 0)
      else step(r, r.flight < (mode === 'clean' ? 1 : 0.5) ? 2 : 0)
      if (!r.air || !r.flight) continue
      const [dx, ds] = jump ? jumpField.slope(r.x, r.s) : [0, slope(r.s)]
      previous = landingMotion(r.air, ds * r.v + dx * (r.vx ?? 0) - r.vy)
      for (const k of ['camera', 'gaze', 'shoulders', 'knees']) {
        if (previous[k] > 0) first[k] ??= r.tick
      }
    }
    if (jump) assert.equal(r.status, 'finished')
    else {
      assert.equal(r.results[0].crash, mode === 'miss')
      assert.equal(r.results[0].backwards, mode === 'switch')
    }
    assert.ok(first.camera < first.gaze && first.gaze < first.shoulders, mode)
    assert.ok(first.shoulders < first.knees && first.knees < r.tick - 10, mode)
    assert.deepEqual(previous, landingMotion(0, 0, 0), mode)
  }
  // A parallel descent and a completed recovery both leave the camera steady.
  assert.deepEqual(landingMotion(0.1, 0), landingMotion(0, 0, 0.4))
})

test('spotting the runout preserves every mould, binding and subsequent replay or crash pose', () => {
  for (const [name, mould] of Object.entries(data)) {
    const rig = physicsRig(mould)
    function pose(motion) {
      rig.pose(0, 0, 4, 0, motion?.knees, 0, motion)
      return fallPose(rig)
    }
    const rest = pose()
    const look = pose(landingMotion(4.5, 10))
    assert.ok(look.head.distanceTo(rest.head) > 0.01, name)
    assert.deepEqual(look.shoulderL, rest.shoulderL)
    const open = pose(landingMotion(2.6, 10))
    assert.ok(open.shoulderL.distanceTo(rest.shoulderL) > 0.05, name)
    assert.deepEqual(open.kneeR, rest.kneeR)
    const ready = landingMotion(0.1, 10, 0, 1, 1.12)
    const braced = pose(ready)
    assert.ok(braced.kneeR.distanceTo(rest.kneeR) > 0.008, name)
    for (const side of ['L', 'R']) {
      const ankle = 'ankle' + side
      assert.ok(braced[ankle].distanceTo(rest[ankle]) < 1e-6, name)
      for (const [a, b] of [['hip', 'knee'], ['knee', 'ankle'], ['shoulder', 'elbow'], ['elbow', 'wrist']]) {
        const span = (p) => p[a + side].distanceTo(p[b + side])
        assert.ok(Math.abs(span(rest) - span(braced)) < 1e-6, name)
      }
    }
    assert.deepEqual(rest, pose())
    assert.deepEqual(braced, pose(ready))
  }
})

test('ski flex rebounds from takeoff and peaks before the knees without moving the scored contact', () => {
  assert.ok(takeoffFlex(0.05, 1) > 0.5)
  assert.ok(takeoffFlex(0.16, 1) < 0)
  assert.equal(takeoffFlex(0.24, 1), 0)
  assert.equal(landingFlex(1, 0, 0.55), 0)
  const early = 3 / HZ
  const late = 8 / HZ
  assert.ok(landingFlex(1, early) > landingFlex(1, late))
  assert.ok(landingStroke(1, early) < landingStroke(1, late))
  assert.equal(landingFlex(1, 0.4, 0.25), 0.25)
  for (const z of [-1.59, 1.06]) assert.ok(skiLift(z) * landingFlex(1, early) >= 0.01)
  for (const z of [-0.53, 0, 0.53]) assert.equal(skiLift(z) * landingFlex(1, early), 0)
})

test('jump marks drive a held finish or a pitch correction with both boots locked', () => {
  function landed(ticks) {
    const run = createJump(-9)
    while (run.status === 'running') stepJump(run, run.took && run.airSteps < ticks ? -1 : 0)
    return run
  }
  const clean = landed(20)
  const tail = landed(220)
  const nose = landed(0)
  // All three nearly saturate the ordinary shock animation. They must still look different.
  for (const hit of [clean, tail, nose]) assert.ok(hit.shock > 0.95)
  const cue = (r, t) => jumpSettle(null, t, styleMarks(r).landing, r.error)
  assert.ok(cue(clean, 0.35).spread > 1)
  assert.ok(cue(tail, 0.35).spread < 0.4)
  assert.ok(cue(tail, 0.1).correct > 0)
  assert.ok(cue(nose, 0.1).correct < 0)
  for (const mould of Object.values(data)) {
    const rig = physicsRig(mould)
    function pose(r, t) {
      rig.pose(0, 0, 1, 0, 0, 0, r ? cue(r, t) : null)
      return fallPose(rig)
    }
    const rest = pose()
    for (const hit of [clean, tail, nose]) {
      const finish = pose(hit, 0.24)
      for (const side of ['L', 'R']) {
        const length = (p) => p['wrist' + side].distanceTo(p['shoulder' + side])
        assert.ok(Math.abs(length(finish) - length(rest)) < 1e-6)
        assert.deepEqual(finish['ankle' + side], rest['ankle' + side])
        assert.deepEqual(finish['tip' + side], rest['tip' + side])
      }
      assert.deepEqual(pose(hit, 0.84), rest)
      assert.deepEqual(pose(hit, 0), rest)
      assert.deepEqual(pose(hit, 0.24), finish)
    }
  }
})

test('flight settles progressively and gives the last airborne tick back to the landing pose', () => {
  for (const trim of [0, -0.37, 1]) {
    const run = createJump()
    let previous = 0
    let peak = 0
    while (run.status === 'running') {
      const input = run.took
        ? Math.abs(run.angle) < Math.abs(trim) ? Math.sign(trim) : 0
        : run.s >= 25.16 && run.trigger === null ? 2 : 0
      stepJump(run, input)
      if (!run.took || !run.air) continue
      const [dx, ds] = jumpField.slope(run.x, run.s)
      const approach = landingMotion(run.air, ds * run.v + dx * run.vx - run.vy).camera
      const glide = jumpGlide(run.airSteps / 120, run.air, approach)
      if (!run.airSteps) assert.equal(glide, 0)
      assert.ok(Math.abs(glide - previous) < 0.06)
      peak = Math.max(peak, glide)
      previous = glide
    }
    assert.equal(peak, 1)
    assert.equal(previous, 0)
    assert.equal(run.status, trim === 1 ? 'crash' : 'finished')
  }
  assert.equal(jumpGlide(2, 0, 0), 0)
})

test('the glide fits each mould to the ski without moving either boot or changing a replay seek', () => {
  for (const [name, mould] of Object.entries(data)) {
    const rig = physicsRig(mould)
    function sample(glide) {
      rig.pose(0, 1, 3, 0, 0, 0, { ...landingMotion(5, 0), glide })
      return fallPose(rig)
    }
    const upright = sample(0)
    const halfway = sample(0.5)
    const flight = sample(1)
    const angle = (p) => Math.atan2(p.head.y - p.ankleL.y, p.ankleL.z - p.head.z) * 180 / Math.PI
    assert.ok(angle(upright) > angle(halfway) && angle(halfway) > angle(flight), name)
    assert.ok(angle(flight) >= 28 && angle(flight) < 31, name)
    for (const side of ['L', 'R']) {
      for (const anchor of ['ankle', 'tip', 'heel', 'mount']) {
        const id = anchor + side
        assert.ok(flight[id].distanceTo(upright[id]) < 1e-6, name)
      }
      assert.ok(flight['wrist' + side].y > 0.25, name)
    }
    assert.deepEqual(sample(0.5), halfway)
    assert.deepEqual(sample(0), upright)
  }
})
