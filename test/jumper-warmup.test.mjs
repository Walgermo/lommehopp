import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { Color, Group, MeshStandardMaterial } from 'three'
import { assets, createGLTFLoader } from '../src/core/assets.js'
import { withReveal } from '../src/gpu/prewarm.js'

test('Daylight warm-up leaves the lantern unloaded until moonlight is selected', async (t) => {
  const loader = createGLTFLoader().register(() => ({
    name: 'geometry-only',
    loadMaterial: () => Promise.resolve(new MeshStandardMaterial()),
  }))
  const requests = []
  t.mock.method(assets, 'model', async (url) => {
    requests.push(url)
    if (url === '/lykt.glb') return { scene: new Group() }
    const data = await readFile(new URL('../public' + url, import.meta.url))
    return loader.parseAsync(new Uint8Array(data).buffer, '')
  })
  const { createJumper } = await import('../src/jumper.js')
  const { root, band } = createJumper({ bounceTint: { value: new Color() }, toySky: {} }, { obstacles: [] })
  const renderer = { render() {} }
  const warm = () => withReveal(renderer, [root], () => renderer.render(root))
  warm()
  assert.deepEqual(requests, ['/hopper.glb'])
  assert.equal(band.visible, false)
  band.visible = true
  await new Promise((resolve) => setImmediate(resolve))
  warm()
  assert.deepEqual(requests, ['/hopper.glb', '/lykt.glb'])
  assert.equal(band.visible, true)
  assert.equal(band.children.length, 2) // emitter and lantern
})
