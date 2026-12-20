import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import * as T from 'three/webgpu'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { assembleProps } from '../src/krasj/props.js'
import { impacts } from '../src/krasj/impacts.js'
import { createRun, HZ, step } from '../src/krasj/physics.js'
import { OBJECTS } from '../src/krasj/layout.js'

async function kitScene() {
  const file = await readFile(new URL('../public/krasj.glb', import.meta.url))
  const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength)
  const kit = await new GLTFLoader().parseAsync(bytes, '')
  return kit.scene
}

test('Ski prints follow the bank and stop on timber, with loose snow cleared near the lens', () => {
  const scene = new T.Scene()
  const draw = impacts(scene, { tier: 0, mobile: true, reduced: { matches: true } })
  const camera = { position: new T.Vector3(0, 20, 0) }
  const trail = [1, 2].map(tick => ({
    x: 0, s: 1 + tick * 0.15, y: 2, air: 0, bank: 0.22, grade: 0, v: 16, lean: 0, tick,
  }))
  const run = { events: [], trail, kickAt: -HZ }
  const print = scene.getObjectByName('skiPrint')
  const crystals = scene.getObjectByName('iceCrystals')
  draw(run, 2 / HZ, camera)
  assert.ok(print.visible && crystals.visible)
  const p = print.geometry.attributes.position
  assert.ok(Math.abs((p.getY(6) - p.getY(0)) / (p.getX(6) - p.getX(0)) - 0.22) < 1e-4)
  camera.position.set(0, 2, -1)
  draw(run, 2 / HZ, camera)
  assert.equal(crystals.count, 0)
  camera.position.set(0, 20, 0)
  for (const point of trail) {
    point.s += 345
    point.x = 11
  }
  draw(run, 2 / HZ, camera)
  assert.equal(print.visible, false)
  assert.equal(crystals.count, 0)
})

test('Krasj breakaways match authored collider bounds and replay at identical transforms', async () => {
  const scene = new T.Scene()
  const update = assembleProps(scene, { tier: 1, mobile: false, reduced: { matches: false } }, await kitScene())
  for (const kind of new Set(OBJECTS.map(o => o.kind))) {
    const { w, h, d } = OBJECTS.find(o => o.kind === kind)
    const body = scene.getObjectByName('krasj-' + kind)
    body.geometry.computeBoundingBox()
    const size = body.geometry.boundingBox.getSize(new T.Vector3())
    assert.ok(size.distanceTo(new T.Vector3(w, h, d)) < 1e-5, kind)
    assert.ok(scene.getObjectByName('krasj-' + kind + '-fragment-1'), kind)
  }
  function at(s) {
    const r = createRun()
    while (!r.done && r.s < s) step(r, 0)
    const camera = { position: new T.Vector3(r.x, r.y + 4, -r.s + 6) }
    update(r, r.tick / HZ, camera)
    return scene.children.filter(m => m.visible).map(m => {
      assert.ok(m.count > 0 && m.count <= m.instanceMatrix.count)
      const visible = m.instanceMatrix.array.slice(0, 16 * m.count)
      assert.ok(visible.every(Number.isFinite))
      return [m.name, visible]
    })
  }
  const start = at(0)
  const first = at(OBJECTS[0].s + 1)
  assert.ok(!start.some(([name]) => name.includes('fragment')))
  assert.ok(first.some(([name]) => name.includes('fragment')))
  at(350)
  assert.deepEqual(at(OBJECTS[0].s + 1), first)
  assert.deepEqual(at(0), start)
})

test('A scored ricochet moves the authored breakaway to its destination at the recorded tick', async () => {
  const scene = new T.Scene()
  const reduced = { matches: false }
  const update = assembleProps(scene, { tier: 0, mobile: true, reduced }, await kitScene())
  const origin = new T.Vector3()
  const matrix = new T.Matrix4()
  for (const [kind, first] of [
    ['barrel', 'cask'], ['sled', 'runners'], ['cart', 'frame'], ['log', 'front'],
    ['table', 'top'], ['support', 'beam'], ['bell', 'hammer'],
  ]) {
    const source = OBJECTS.find(o => o.kind === kind)
    const target = OBJECTS.find(o => o.s > source.s + 1.5 && Math.abs(o.x - source.x) < 5)
    const mesh = scene.getObjectByName('krasj-' + kind + '-fragment-0')
    assert.equal(mesh.geometry.name, first)
    const run = createRun()
    run.x = source.x
    run.s = source.s
    run.y = source.base
    const camera = { position: new T.Vector3(run.x, run.y + 5, -run.s + 10) }
    run.events.push({
      id: source.id, tick: 120, launches: [{ id: target.id, tick: 144 }],
      v: 22, vx: 0, side: 1, reaction: 'hit',
    })
    function at(tick) {
      run.tick = tick
      update(run, tick / HZ, camera)
      assert.equal(mesh.count, 1)
      mesh.getMatrixAt(0, matrix)
      assert.ok(matrix.elements.every(Number.isFinite))
      return origin.setFromMatrixPosition(matrix).clone()
    }
    const start = at(120)
    const middle = at(132)
    assert.ok(start.distanceTo(middle) > 0.2)
    const end = at(144)
    assert.ok(Math.abs(end.x - target.x) < 1e-4)
    assert.ok(Math.abs(end.z + target.s) < 1e-4)
    assert.ok(end.y >= target.base)
    assert.deepEqual(at(132), middle)
    reduced.matches = true
    assert.deepEqual(at(144).x, end.x)
    assert.deepEqual(at(144).z, end.z)
    reduced.matches = false
  }
})
