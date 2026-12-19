import test from 'node:test'
import assert from 'node:assert/strict'
import { verifyWebGPUDraw } from '../src/gpu/renderer-recovery.js'

test('the startup draw checks each device and always releases its target', async () => {
  const original = {}
  let current = original
  let draws = 0, released = 0
  const renderer = {
    getRenderTarget: () => current,
    setRenderTarget(target) {
      current = target
    },
    render(quad) {
      assert.ok(quad.isQuadMesh)
      assert.equal(current.width, 1)
      assert.equal(current.height, 1)
      current.addEventListener('dispose', () => released++)
      draws++
    },
    async readRenderTargetPixelsAsync(target) {
      assert.equal(target, current)
      return Uint8Array.of(0, 255, 0, 255)
    },
  }
  await verifyWebGPUDraw(renderer)
  assert.equal(current, original)
  await assert.rejects(
    verifyWebGPUDraw({ ...renderer, readRenderTargetPixelsAsync: async () => Uint8Array.of(0, 0, 0, 255) }),
    /paint failed/,
  )
  assert.equal(current, original)
  await assert.rejects(
    verifyWebGPUDraw({ ...renderer, readRenderTargetPixelsAsync: () => Promise.reject(Error('device lost')) }),
    /device lost/,
  )
  assert.equal(current, original)
  assert.equal(draws, 3)
  assert.equal(released, 3)
})
