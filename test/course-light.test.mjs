import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three/webgpu'
import { vec3 } from 'three/tsl'
import { courseField, iceWindow } from '../src/gi/course-field.js'
import { courseLighting } from '../src/gi/course-light.js'

function sample({ pixels, width, minX, minS, scale }, x, s) {
  return pixels[Math.round((s - minS) / scale) * width + Math.round((x - minX) / scale)]
}

test('sparse lighting reuses its workspace without bleeding between patches or wrapping at edges', () => {
  const sources = [
    [-12, -4],
    [-12, 87],
    [-12, 610],
    [0, 610],
  ]
  const field = courseField(sources)
  assert.equal(field.clusters, 3)
  assert.deepEqual(courseField(sources), field)
  assert.equal(sample(field, -12, -4), sample(field, -12, 87))
  assert.ok(sample(field, -12, -4) > 100)
  assert.equal(sample(field, -12, 33), 0)
  assert.ok(sample(field, 0, 610) > 100)
  assert.ok(field.pixels.subarray(0, field.width).every((v) => v === 0))
  assert.ok(field.pixels.subarray(-field.width).every((v) => v === 0))
  assert.ok(!courseField([]).pixels.some(Boolean))
  const large = courseField([
    [-800, -2000],
    [600, 3000],
  ])
  assert.ok(large.width <= 512 && large.height <= 1536)
  assert.ok(sample(large, 600, 3000) > 0)
})
test('a solid wall dims the far side and leaves the source side lit', () => {
  const lamps = [[0, 0]]
  const light = courseField(lamps)
  const blocked = courseField(lamps, [[3, 0, 1, 9]])
  assert.ok(sample(blocked, 6, 0) < sample(light, 6, 0) * 0.5)
  assert.equal(sample(blocked, -3, 0), sample(light, -3, 0))
})
test('course swap restores existing emissive nodes and recycles terrain mist without redundant uploads', () => {
  const scene = new T.Scene()
  const options = {
    height: (x, s) => -s,
    mist: [
      [1, 2, 5],
      [3, 4, 7, 1, 0.5, true],
    ],
    sources: [[2, 3, 1, 1, 4]],
    reduced: { matches: true },
  }
  const first = courseLighting(scene, options)
  const pos = scene.getObjectByName('Spindrift').geometry.getAttribute('position')
  const { version } = pos
  first.setMist(options.mist)
  first.update(2, 0, true)
  assert.equal(pos.version, version)
  const y = pos.getY(0)
  first.setMist([[1, 40, 5], options.mist[1]])
  assert.equal(pos.version, version + 1)
  assert.ok(pos.getY(0) < y - 30)
  const mat = new T.MeshStandardNodeMaterial()
  const initial = (mat.emissiveNode = vec3(0.1))
  first.apply(mat)
  const firstNode = mat.emissiveNode
  assert.notEqual(firstNode, initial)
  first.apply(mat)
  assert.equal(mat.emissiveNode, firstNode)
  const second = courseLighting(scene, options)
  second.apply(mat)
  const next = mat.emissiveNode
  first.dispose()
  assert.equal(mat.emissiveNode, next)
  assert.notEqual(next, firstNode)
  second.dispose()
  assert.equal(mat.emissiveNode, initial)
  assert.equal(scene.children.length, 0)
})

test('ice illumination stays anchored across a traverse, a long descent and a rewind', () => {
  const field = iceWindow((x, s) => Math.cos((x - 256) * 0.07 + (s - 5056) * 0.1))
  const summit = field.pixels.slice()
  assert.equal(field.move(25, 28), false)
  assert.equal(field.move(256, 5056), true)
  const far = sample(field, 256, 5056)
  assert.ok(far > 0)
  assert.equal(field.move(320, 4992), true)
  assert.equal(sample(field, 256, 5056), far)
  field.move(0, 0)
  assert.deepEqual(field.pixels, summit)
})
