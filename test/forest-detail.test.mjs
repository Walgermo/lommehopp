import test from 'node:test'
import assert from 'node:assert/strict'
import { Scene } from 'three/webgpu'
import { finishGateLayout } from '../src/diorama-scale.js'
import { finishBeam } from '../src/finish-beam.js'
import { flutter, windDirection, PARK_WIND, POND_WIND, GUST_RATE } from '../src/cloth.js'
import { powder } from '../src/park/powder.js'
import { createRun } from '../src/park/physics.js'

test('the finish drifts sit on the full span without lowering its clearance or adding material groups', () => {
  const { beam } = finishGateLayout()
  const g = finishBeam(beam)
  g.computeBoundingBox()
  assert.equal(g.groups.length, 0)
  assert.ok(g.attributes.position.count / 3 <= 1012)
  assert.ok(Math.abs(g.boundingBox.min.y + beam.height / 2) < 1e-5)
  assert.ok(g.boundingBox.max.y > beam.height / 2 + 0.12)
  assert.ok(Math.abs(g.boundingBox.max.x - beam.width / 2) < 1e-5)
  assert.ok([...g.attributes.uv.array].every((v) => v >= -1e-5 && v <= 1 + 1e-5))
})

test('pennants stream with the fir wind and stay attached to the pole on replay seeks', () => {
  for (const wind of [undefined, PARK_WIND, POND_WIND]) {
    const scene = new Scene()
    const update = flutter(scene, 0, 0, 0, 1, 0.5, { wind })
    const mesh = scene.children[0]
    const direction = windDirection(wind)
    update(2)
    const p = mesh.geometry.attributes.position
    const snapshot = p.array.slice()
    const tip = mesh.localToWorld(mesh.position.clone().fromBufferAttribute(p, 14))
    assert.ok(tip.x * direction.x + tip.z * direction.z > 0.5)
    update(6)
    assert.equal(p.getX(0), 0)
    assert.equal(p.getZ(0), 0)
    update(2)
    assert.deepEqual(p.array, snapshot)
  }
})

test('park bough powder reuses the existing mist batch and follows the local gust clock', () => {
  const r = createRun()
  for (const low of [false, true]) {
    const scene = new Scene()
    const draw = powder(scene, low, false, [{ x: -10, s: 0, y: 4, phase: 0 }])
    const { geometry } = scene.children.find((m) => m.geometry.attributes.mist)
    const capture = (time) => {
      draw(r, 720, time)
      return geometry.attributes.particleCenter.array.slice(0, 3 * geometry.instanceCount)
    }
    const peak = (Math.PI + 0.56) / GUST_RATE
    const hit = capture(peak + 0.5)
    assert.equal(hit.length, low ? 0 : 12)
    if (!low) assert.ok(hit[1] < 4 && hit[2] > 0)
    assert.equal(capture(peak + 2).length, 0)
    assert.equal(capture(0).length, 0)
    assert.deepEqual(capture(peak + 0.5), hit)
  }
})
