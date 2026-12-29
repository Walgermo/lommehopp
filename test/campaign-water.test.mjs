import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three/webgpu'
import { channelSurface } from '../src/campaign/channel-view.js'
import { pondCabins } from '../src/pond/arena.js'
import { createWater } from '../src/pond/water.js'

test('The launch leaves a bounded wake past the ski pond, with no ski gates and no foam on retry', () => {
  const scene = new T.Scene()
  const camera = new T.PerspectiveCamera()
  const water = createWater(scene, {
    renderer: {},
    camera,
    sun: new T.DirectionalLight(),
    channel: channelSurface,
    tier: 0,
  })
  try {
    const sheet = scene.getObjectByName('pondWater')
    sheet.geometry.computeBoundingBox()
    const { min, max } = sheet.geometry.boundingBox
    assert.ok(min.z < -350 && max.z > 16 && min.x < -14 && max.x > 14)
    const run = { x: 0, s: 324, v: 5, vx: 0, bank: 0, entryAt: 1, phase: 'water' }
    // A skipped frame and a repeated one should neither leave gaps nor
    // double the disturbance. The encoded signed height range is ±0.4 m.
    for (let tick = 8; tick <= 240; tick += 8) {
      run.tick = tick
      run.s = 324 + tick / 24
      water.update(run, tick / 120)
    }
    const pixels = water.field.map.image.data
    let foam = 0
    for (let i = 0; i < pixels.length; i += 4) {
      assert.ok(pixels[i] > 0 && pixels[i] < 255)
      if (pixels[i + 3] > 0) foam++
    }
    assert.ok(foam > 40)
    const previous = pixels.slice()
    water.update(run, 2)
    assert.deepEqual(pixels, previous)
    water.update({ ...run, tick: 0, s: 0 }, 0)
    assert.ok(pixels.every((v, i) => v === (i % 4 === 3 ? 0 : 128)))
  } finally {
    water.dispose()
  }
  assert.equal(scene.getObjectByName('pondWater'), undefined)
})

test('A shoreline turn keeps the cabin roof, panes and door on the same building', () => {
  function parts(yaw) {
    const root = new T.Group()
    pondCabins(root, [[0, 32, 0, 0.5, yaw]])
    return root.children.flatMap((mesh) =>
      Array.from({ length: mesh.count }, (_, i) => {
        const pose = new T.Matrix4()
        mesh.getMatrixAt(i, pose)
        pose.elements[14] += 32
        return pose
      }),
    )
  }
  const base = parts()
  assert.ok(base.length > 0)
  for (const yaw of [-Math.PI / 2, Math.PI / 2]) {
    const turn = new T.Matrix4().makeRotationY(yaw)
    const rotated = parts(yaw)
    assert.equal(rotated.length, base.length)
    for (const [i, part] of rotated.entries()) {
      const expected = turn.clone().multiply(base[i])
      assert.ok(part.elements.every((v, j) => Math.abs(v - expected.elements[j]) < 0.00001))
    }
  }
})
