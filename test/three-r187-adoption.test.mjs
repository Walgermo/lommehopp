import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three/webgpu'
import { REVISION } from 'three/webgpu'
import { rendererFeatureFlags } from '../src/gpu/renderer.js'
import {
  attachGpuTimestamps,
  passTiming,
  resetPassTiming,
  resolveGpuPassFrame,
  timePass,
  endPassFrame,
} from '../src/gpu/pass-timing.js'

test('three revision is r187 (latest release)', () => {
  assert.equal(String(REVISION), '187')
})

test('rendererFeatureFlags default off; URL can opt in', () => {
  assert.deepEqual(rendererFeatureFlags(''), {
    reversedDepthBuffer: false,
    trackTimestamp: false,
  })
  assert.deepEqual(rendererFeatureFlags('?reversedDepth=1&gpuStamp=1'), {
    reversedDepthBuffer: true,
    trackTimestamp: true,
  })
  assert.deepEqual(rendererFeatureFlags('?reversedDepth=0&gpuStamp=false'), {
    reversedDepthBuffer: false,
    trackTimestamp: false,
  })
})

test('MeshPhysicalNodeMaterial exposes r187 iridescence thickness min/max', () => {
  const mat = new T.MeshPhysicalNodeMaterial({
    iridescence: 0.4,
    iridescenceThicknessMinimum: 220,
    iridescenceThicknessMaximum: 430,
  })
  assert.equal(mat.iridescenceThicknessMinimum, 220)
  assert.equal(mat.iridescenceThicknessMaximum, 430)
  mat.dispose()
})

test('pass timing GPU attach is a no-op without trackTimestamp', async () => {
  resetPassTiming()
  assert.equal(attachGpuTimestamps(null), false)
  assert.equal(attachGpuTimestamps({ backend: { trackTimestamp: false } }), false)
  assert.equal(await resolveGpuPassFrame(), null)
  timePass('opaque', () => {})
  timePass('atmosphere', () => {})
  endPassFrame()
  assert.equal(passTiming.frames, 1)
  assert.equal(passTiming.gpuResolves, 0)
  assert.ok(passTiming.atmosphereMs >= 0)
})

test('pass timing resolves GPU stamps when backend supports them', async () => {
  resetPassTiming()
  const renderer = {
    backend: { trackTimestamp: true },
    async resolveTimestampsAsync(type) {
      assert.equal(type, 'render')
      return 1.25
    },
  }
  assert.equal(attachGpuTimestamps(renderer), true)
  assert.equal(await resolveGpuPassFrame(), 1.25)
  assert.equal(passTiming.gpuRenderMs, 1.25)
  assert.equal(passTiming.gpuResolves, 1)
})

test('curated three-addons re-exports load', async () => {
  const addons = await import('../src/gpu/three-addons.js')
  assert.equal(typeof addons.ssr, 'function')
  assert.equal(typeof addons.gtao, 'function')
  assert.equal(typeof addons.bloom, 'function')
  assert.equal(typeof addons.lensDirt, 'function')
  assert.equal(typeof addons.ggxReflectionSample, 'function')
})
