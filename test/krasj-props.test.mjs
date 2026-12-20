import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import * as T from 'three/webgpu'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { assembleProps } from '../src/krasj/props.js'
import { createRun, HZ, step } from '../src/krasj/physics.js'
import { OBJECTS } from '../src/krasj/layout.js'

test('Krasj breakaways match authored collider bounds and replay at identical transforms', async () => {
  const file = await readFile(new URL('../public/krasj.glb', import.meta.url))
  const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength)
  const kit = await new GLTFLoader().parseAsync(bytes, '')
  const scene = new T.Scene()
  const update = assembleProps(scene, { tier: 1, mobile: false, reduced: { matches: false } }, kit.scene)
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
