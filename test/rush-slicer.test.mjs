import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { Raycaster, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { createCourse } from '../src/rush/course.js'

test('Blender cheese plane fits the launch decks and has an open cutting slot', async () => {
  const glb = await readFile(new URL('../public/fjordrush.glb', import.meta.url))
  const { scene } = await new GLTFLoader().parseAsync(new Uint8Array(glb).buffer, '')
  const mesh = scene.getObjectByName('Slicer')
  const { min, max } = mesh.geometry.boundingBox
  assert.ok(mesh.geometry.hasAttribute('color'))
  assert.ok(max.z > 3, 'wooden handle must extend uphill')
  for (const d of createCourse(713517).decks.filter((d) => !d.rail)) {
    assert.ok(Math.abs(max.x - min.x - d.width) < 1e-5)
    assert.equal(-min.z, d.length)
  }
  const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0))
  function hit(x, down) {
    ray.ray.origin.set(x, 1, -down)
    return ray.intersectObject(mesh).length > 0
  }
  assert.ok(hit(0, 1.4) && hit(0, 2.1))
  assert.ok(hit(-1.2, 1.8) && hit(1.2, 1.8))
  assert.equal(hit(0, 1.8), false)
})
