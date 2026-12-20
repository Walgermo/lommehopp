import assert from 'node:assert/strict'
import test from 'node:test'
import { PerspectiveCamera, Vector3 } from 'three/webgpu'
import { recordSnowFrame } from '../src/edge-spray.js'
import { chaseAngle, crestOffset, frameFreeride, freerideImpact } from '../src/freeride-camera.js'

test('the skier stays in the follow shot over crests, landings and uphill transitions', () => {
  for (const close of [true, false]) {
    for (const aspect of [16 / 9, 390 / 844]) {
      for (const air of [0, 1, 4, 9]) {
        for (const rise of [-14, 0, 8]) {
          const camera = new PerspectiveCamera(62, aspect, 0.08, 5700)
          const back = close ? 4.6 : 7
          camera.position.set(-1, 0.6 * back + 2 + air, back)
          const target = new Vector3(1, rise, -7)
          frameFreeride(camera.position, target, 0, air, 0, camera.fov, close, air)
          camera.lookAt(target)
          camera.updateMatrixWorld()
          for (const point of [
            new Vector3(0, air, 0),
            new Vector3(0, air + 1.52, 0),
            new Vector3(0, air + 0.3, 1),
          ]) {
            point.project(camera)
            assert.ok(Math.abs(point.x) < 0.8 && Math.abs(point.y) < 0.81)
          }
        }
      }
    }
  }
})

function record(steps) {
  const frames = []
  for (const step of steps) frames.push(recordSnowFrame(step, frames.at(-1)))
  return frames
}

const snow = { v: 23, deep: 0.9, hard: 0, lean: 0, vx: -1, shock: 0, air: 0, load: 1 }

test('a landing kicks the camera briefly, then the powder clears independently of draw cadence', () => {
  const frames = record([snow, { ...snow, air: 0.1 }, { ...snow, shock: 0.9 }, ...Array(237).fill(snow)])
  const idle = { left: 0, right: 0, pitch: 0, roll: 0, age: 0 }
  const out = {}
  assert.deepEqual(freerideImpact(out, frames, 2), idle)
  const hit = { ...freerideImpact(out, frames, 8) }
  assert.ok(hit.left > 0.4 && hit.left === hit.right)
  assert.ok(hit.pitch > 0 && hit.roll < 0)
  freerideImpact(out, frames, 71)
  assert.ok(Math.abs(out.pitch) < 0.001 && out.left > 0 && out.left < hit.left)
  assert.deepEqual(freerideImpact(out, frames, 210), idle)
  assert.deepEqual(freerideImpact(out, frames, 8), hit)
})

test('a loaded carve throws snow on one side and cannot continuously retrigger', () => {
  const turn = { ...snow, lean: 0.84 }
  const frames = record([snow, ...Array(230).fill(turn)])
  const hit = freerideImpact({}, frames, 11)
  assert.ok(hit.left > hit.right * 6)
  assert.equal(freerideImpact({}, frames, 226).left, 0)
  for (const extra of [{ hard: 1 }, { load: 0 }, { air: 2 }, { v: 2 }]) {
    const sample = record([snow, ...Array(10).fill({ ...turn, ...extra })])
    assert.equal(freerideImpact({}, sample, 11).left, 0)
  }
})

test('the shoulder move eases over the crest and settles on seeks without disturbing reduced motion', () => {
  const frames = [...Array(45).fill({ air: 0 }), ...Array(60).fill({ air: 7 }), ...Array(45).fill({ air: 0 })]
  for (const close of [true, false]) {
    const high = crestOffset(frames, 90, false, close)
    assert.ok(high > 1 && high < 2.8)
    assert.equal(crestOffset(frames, 90, true, close), 0)
    assert.equal(crestOffset(frames, 45, false, close), 0)
    assert.ok(crestOffset(frames, 46, false, close) < high / 4)
    assert.ok(crestOffset(frames, 106, false, close) > high / 2)
    assert.equal(crestOffset(frames, 150, false, close), 0)
    assert.equal(crestOffset(frames.slice(0, 90), 90, false, close), high)
  }
})

test('the mono-ski stays in profile on the ground, easing back into line for turns and portrait', () => {
  const frames = Array.from({ length: 105 }, (_, i) => ({
    air: Math.max(0, 5 - 0.2 * Math.abs(i - 38)),
  }))
  for (const close of [true, false]) {
    const angle = (tick, bank = 0, portrait = false) =>
      chaseAngle(frames, tick, 64, bank, close, portrait, false)
    const level = angle(105)
    assert.ok(level < -0.15 && level > -0.26)
    const peak = angle(44)
    assert.ok(peak < level && peak > -0.5)
    assert.ok(Math.abs(angle(44, 0, true)) < Math.abs(peak))
    assert.ok(Math.abs(angle(44, 1)) < Math.abs(peak))
    assert.equal(angle(44, 1), angle(44, -1))
    assert.equal(chaseAngle(frames, 44, 0, 0, close, false, false), 0)
    assert.equal(chaseAngle(frames, 44, 64, 0, close, false, true), 0)
    for (let i = 2; i <= frames.length; i++) {
      assert.ok(Math.abs(angle(i) - angle(i - 1)) < 0.019, 'no abrupt rotation on landing')
      assert.equal(chaseAngle(frames.slice(0, i), i, 64, 0, close, false, false), angle(i))
    }
  }
})
