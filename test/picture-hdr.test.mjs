// HDR picture pipeline helpers (docs/picture-pipeline.md): render-target type
// fallback, target-following scopes, bloom budget, cascade filter width.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import * as T from 'three/webgpu'
import { hdrType } from '../src/gpu/picture.js'
import { bloomBudget } from '../src/gpu/bloom.js'
import { viewZSamples, withTargetScope } from '../src/gpu/view-z-mrt.js'
import { cutoutCoverage, setCutoutCoverage } from '../src/gpu/cutout.js'
import { cascadeRadius, sunShadowPlan } from '../src/gpu/sun-shadow.js'
import { renderFeatures } from '../src/graphics.js'

const webgl = (names) => ({ backend: { isWebGLBackend: true, extensions: { has: (n) => names.includes(n) } } })

test('scene targets are RGBA16F where the backend can render to it, 8-bit otherwise', () => {
  assert.equal(hdrType({ backend: { isWebGPUBackend: true } }), T.HalfFloatType)
  assert.equal(hdrType(webgl(['EXT_color_buffer_float'])), T.HalfFloatType)
  assert.equal(hdrType(webgl(['EXT_color_buffer_half_float'])), T.HalfFloatType)
  assert.equal(hdrType(webgl([])), T.UnsignedByteType)
})

test('two-attachment MSAA only where every MRT slot can be multisampled', () => {
  assert.equal(viewZSamples(webgl([]), 4), 4)
  assert.equal(viewZSamples(webgl(['WEBGL_multisampled_render_to_texture']), 4), 0)
  assert.equal(viewZSamples({ backend: { isWebGPUBackend: true } }, 4), 4)
  assert.equal(viewZSamples(webgl([]), 1), 0)
})

test('a target scope follows the render target through nested passes and restores on throw', () => {
  const frame = {},
    mirror = {}
  const renderer = {
    current: null,
    setRenderTarget(t) {
      this.current = t
    },
    getRenderTarget() {
      return this.current
    },
  }
  const log = []
  const scope = { enter: () => log.push('in'), leave: () => log.push('out') }
  withTargetScope(renderer, frame, scope, () => {
    renderer.setRenderTarget(frame)
    renderer.setRenderTarget(mirror)
    renderer.setRenderTarget(frame)
    renderer.setRenderTarget(frame)
  })
  assert.deepEqual(log, ['in', 'out', 'in', 'out'])
  assert.equal(Object.hasOwn(renderer, 'setRenderTarget'), true)
  log.length = 0
  const proto = Object.create({
    setRenderTarget(t) {
      this.current = t
    },
    getRenderTarget() {
      return this.current
    },
  })
  assert.throws(() =>
    withTargetScope(proto, frame, scope, () => {
      proto.setRenderTarget(frame)
      throw new Error('draw failed')
    }),
  )
  assert.deepEqual(log, ['in', 'out'])
  assert.equal(Object.hasOwn(proto, 'setRenderTarget'), false)
})

test('setCutoutCoverage switches the uniform and reports the previous state', () => {
  assert.equal(setCutoutCoverage(true), false)
  assert.equal(cutoutCoverage.value, 1)
  assert.equal(setCutoutCoverage(false), true)
  assert.equal(cutoutCoverage.value, 0)
})

test('bloom: 2·levels−1 passes, a few MB at 720p', () => {
  assert.deepEqual(bloomBudget(0, { x: 1280, y: 720 }), { passes: 0, bytes: 0 })
  const b = bloomBudget(6, { x: 1280, y: 720 })
  assert.equal(b.passes, 11)
  assert.equal(b.bytes, (640 * 360 + 320 * 180 + 160 * 90 + 80 * 45 + 40 * 23 + 20 * 12) * 8)
  assert.ok(b.bytes < 2.5e6)
})

test('cascades keep the single map’s world-space filter width', () => {
  // 4.2 texels of a 76-unit map at 2048: ~15.6 cm of blur.
  const texel = 76 / 2048
  assert.equal(cascadeRadius(4.2, texel, 0.0095), 4.2) // near cascade: clamped, sharper
  const far = cascadeRadius(4.2, texel, 0.06)
  assert.ok(Math.abs(far * 0.06 - 4.2 * texel) < 1e-9)
  assert.equal(cascadeRadius(4.2, texel, 1), 1.05)
  const plan = sunShadowPlan(renderFeatures('kvalitet'))
  // Kvalitet's middle cascade ends near 29 units and the near one by 11.
  assert.ok(plan.splits[0] * plan.maxFar <= 11)
  assert.ok(plan.splits[1] * plan.maxFar <= 30)
})

test('the compact modes and Hytta share the lens frame: no own bloom, grade or alpha focus', async () => {
  const compact = await readFile(new URL('../src/gpu/compact-lens.js', import.meta.url), 'utf8')
  assert.match(compact, /makeViewZTarget\(/)
  assert.match(compact, /installScreenAO\(renderer, ao\)/)
  assert.match(compact, /cutoutMode\(\{ enabled: features\.cutoutCoverage, samples: frame\.samples \}\)/)
  assert.doesNotMatch(compact, /getOutput/)
  for (const [file, mode] of [
    ['../src/pond/view.js', 'pond'],
    ['../src/park/view.js', 'park'],
    ['../src/krasj/view.js', 'krasj'],
    ['../src/krasj/hytta/view.js', 'hytta'],
  ]) {
    const source = await readFile(new URL(file, import.meta.url), 'utf8')
    assert.match(source, new RegExp(`compactLens\\(renderer, tier, \\w+, '${mode}'`))
    assert.doesNotMatch(source, /BloomNode|cabinLens/)
  }
})
