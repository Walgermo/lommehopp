import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three/webgpu'
import { REVISION } from 'three/webgpu'
import { rendererFeatureFlags } from '../src/gpu/renderer.js'
import {
  attachGpuTimestamps,
  enableGpuStamp,
  gpuStampAvailable,
  lapGpuTimer,
  passTiming,
  resetPassTiming,
  resolveGpuPassFrame,
  timePass,
  endPassFrame,
} from '../src/gpu/pass-timing.js'

test('three revision is r188 (latest release)', () => {
  assert.equal(String(REVISION), '188')
})

test('rendererFeatureFlags default off; URL can opt in', () => {
  assert.deepEqual(rendererFeatureFlags(''), {
    reversedDepthBuffer: false,
    gpuStamp: false,
  })
  assert.deepEqual(rendererFeatureFlags('?reversedDepth=1&gpuStamp=1'), {
    reversedDepthBuffer: true,
    gpuStamp: true,
  })
  assert.deepEqual(rendererFeatureFlags('?reversedDepth=0&gpuStamp=false'), {
    reversedDepthBuffer: false,
    gpuStamp: false,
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

// A stand-in for a renderer whose backend has timestamp queries: GPUTimer
// calls backend.beginTimer() / endTimer() and checks renderer._initialized.
function timedRenderer(deltas) {
  let next = 0
  return {
    _initialized: true,
    backend: {
      hasTimestamp: true,
      beginTimer: () => ({ id: next++ }),
      endTimer: async (timer) => ({ start: null, end: null, delta: deltas[timer.id] }),
    },
  }
}

test('pass timing GPU attach is a no-op without gpuStamp or timestamp queries', async () => {
  resetPassTiming()
  assert.equal(attachGpuTimestamps(null), false)
  const plain = timedRenderer([1])
  assert.equal(attachGpuTimestamps(plain), false, 'not opted in with ?gpuStamp=1')
  const noQueries = { _initialized: true, backend: { hasTimestamp: false } }
  enableGpuStamp(noQueries)
  assert.equal(gpuStampAvailable(noQueries), false)
  assert.equal(attachGpuTimestamps(noQueries), false)
  assert.equal(await resolveGpuPassFrame(), null)
  assert.equal(await lapGpuTimer(noQueries), null)
  timePass('opaque', () => {})
  timePass('atmosphere', () => {})
  endPassFrame()
  assert.equal(passTiming.frames, 1)
  assert.equal(passTiming.gpuResolves, 0)
  assert.ok(passTiming.atmosphereMs >= 0)
})

test('pass timing reads GPU frame times through three r188 GPUTimer laps', async () => {
  resetPassTiming()
  const renderer = timedRenderer([1.25, 2.5])
  enableGpuStamp(renderer)
  assert.equal(attachGpuTimestamps(renderer), true)
  assert.equal(await resolveGpuPassFrame(), 1.25)
  assert.equal(await resolveGpuPassFrame(), 2.5)
  assert.equal(passTiming.gpuRenderMs, 3.75)
  assert.equal(passTiming.gpuResolves, 2)
  attachGpuTimestamps(null)
})

test('no trackTimestamp / resolveTimestampsAsync left (removed in r188)', async () => {
  const { readFile } = await import('node:fs/promises')
  for (const path of ['gpu/renderer.js', 'gpu/bench.js', 'gpu/pass-timing.js']) {
    const code = (await readFile(new URL('../src/' + path, import.meta.url), 'utf8')).replace(
      /\/\*[\s\S]*?\*\//g,
      '',
    )
    assert.doesNotMatch(code, /\.trackTimestamp|resolveTimestampsAsync\(/, path)
  }
})

test('curated three-addons re-exports load', async () => {
  const addons = await import('../src/gpu/three-addons.js')
  assert.equal(typeof addons.ssr, 'function')
  assert.equal(typeof addons.gtao, 'function')
  assert.equal(typeof addons.bloom, 'function')
  assert.equal(typeof addons.lensDirt, 'function')
  assert.equal(typeof addons.ggxReflectionSample, 'function')
})

test('sky specular: no analytic sky reflection without an environment map (r188)', async () => {
  const { SkySpecularNode, installSkySpecular } = await import('../src/gpu/sky-specular.js')
  const node = new SkySpecularNode()
  const lit = new T.Scene()
  lit.environment = new T.Texture()
  // Coverage (alpha) 1 replaces the hemisphere's reflection with zero; 0 keeps three's own.
  assert.equal(node.setup({ scene: new T.Scene() }).value.w, 1)
  assert.equal(node.setup({ scene: lit }).value.w, 0)
  const renderer = { contextNode: { value: { getOutput: 1 } } }
  const remove = installSkySpecular(renderer)
  assert.equal(renderer.contextNode.value.getOutput, 1, 'keeps earlier context entries')
  assert.ok(renderer.contextNode.value.indirectSpecular instanceof SkySpecularNode)
  remove()
  assert.deepEqual(renderer.contextNode, { value: { getOutput: 1 } })
})
