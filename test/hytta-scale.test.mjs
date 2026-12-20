import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { Box3, MeshBasicMaterial } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import {
  BODY_HEIGHT,
  SKI_HALF_WIDTH,
  SKI_LENGTH,
  SKI_TAIL,
  SKI_TIP,
  TOY_SCALE,
} from '../src/krasj/hytta/scale.js'

test('All five Hytta moulds have a 20 cm mono-ski with the same binding position', async () => {
  // Load the actual vertices and node transforms. Skip browser-only texture decoding.
  const loader = new GLTFLoader().register(() => ({
    name: 'geometry-only',
    loadMaterial: () => Promise.resolve(new MeshBasicMaterial()),
  }))
  const near = (a, b, name) =>
    assert.ok(Math.abs(a - b) < 1e-6, name + ' measured ' + a + ' m, expected ' + b)
  let widest = 0
  for (const name of ['hopper', 'vintage', 'alpine', 'classic', 'retro']) {
    const data = await readFile(new URL('../public/' + name + '.glb', import.meta.url))
    const { scene } = await loader.parseAsync(new Uint8Array(data).buffer, '')
    scene.scale.setScalar(TOY_SCALE)
    scene.updateMatrixWorld(true)
    const { min, max } = new Box3().setFromObject(scene.getObjectByName('ski'), true)
    near(max.z - min.z, 0.2, name)
    near(-min.z, SKI_TIP, name + ' tip')
    near(max.z, SKI_TAIL, name + ' tail')
    widest = Math.max(widest, -min.x, max.x)
    if (name === 'hopper') {
      const height = new Box3().setFromObject(scene, true).max.y
      assert.ok(Math.abs(height - BODY_HEIGHT) < 0.001)
    }
  }
  near(widest, SKI_HALF_WIDTH, 'widest edge')
  near(SKI_TIP + SKI_TAIL, SKI_LENGTH, 'deck length')
})
