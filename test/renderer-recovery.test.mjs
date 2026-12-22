import test from 'node:test'
import assert from 'node:assert/strict'
import { verifyWebGPUDraw, watchRendererLoss } from '../src/gpu/renderer-recovery.js'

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

function lossPage(booting, welcome) {
  const went = []
  const body = { classList: { contains: (name) => booting && name === 'booting' }, append: () => went.push('dialog') }
  const make = () => ({ setAttribute() {}, append() {}, showModal() {} })
  const canvas = Object.assign(new EventTarget(), { isConnected: true, dataset: {} })
  const events = new EventTarget()
  const saved = ['document', 'location', 'addEventListener', 'removeEventListener'].map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)])
  const define = (key, value) => Object.defineProperty(globalThis, key, { value, configurable: true })
  define('document', { body, createElement: make, getElementById: (id) => (id === 'welcome' && welcome ? { hidden: false } : null) })
  define('location', { href: 'https://example.test/?bane=2', replace: (url) => went.push(url) })
  define('addEventListener', events.addEventListener.bind(events))
  define('removeEventListener', events.removeEventListener.bind(events))
  const restore = () => {
    for (const [key, old] of saved) old ? Object.defineProperty(globalThis, key, old) : delete globalThis[key]
  }
  return { went, canvas, events, restore }
}

for (const [name, booting, native, expected] of [
  ['WebGPU lost while loading restarts once with WebGL', true, true, 'https://example.test/?bane=2&renderer=webgl'],
  ['WebGL lost while loading does not restart by itself', true, false, 'dialog'],
  ['WebGPU lost during a run asks first', false, true, 'dialog'],
])
  test(name, () => {
    const { went, canvas, restore } = lossPage(booting)
    try {
      const renderer = { onDeviceLost() {}, backend: { isWebGPUBackend: native } }
      watchRendererLoss(renderer, canvas)
      renderer.onDeviceLost({})
      renderer.onDeviceLost({})
      assert.deepEqual(went, [expected])
    } finally {
      restore()
    }
  })

// WebKit leaves device.lost pending after its GPU process ends; only the calls fail.
for (const [name, booting, welcome, expected] of [
  ['while loading', true, false, 'https://example.test/?bane=2&renderer=webgl'],
  ['behind the start screen', false, true, 'https://example.test/?bane=2&renderer=webgl'],
  ['during a run', false, false, 'dialog'],
])
  test(`failing WebGPU calls report the loss ${name}`, () => {
    const { went, canvas, events, restore } = lossPage(booting, welcome)
    try {
      let stopped = 0
      watchRendererLoss({ onDeviceLost: () => stopped++, backend: { isWebGPUBackend: true } }, canvas)
      const fail = (message) => events.dispatchEvent(Object.assign(new Event('error'), { error: new Error(message) }))
      fail('x is undefined')
      assert.deepEqual([went, stopped], [[], 0])
      for (let i = 0; i < 3; i++) fail('GPUDevice.createCommandEncoder: Unable to make command encoder.')
      assert.deepEqual([went, stopped], [[expected], 1])
    } finally {
      restore()
    }
  })
