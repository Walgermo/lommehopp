import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {
  AdditiveBlending,
  CustomBlending,
  MeshBasicNodeMaterial,
  MultiplyBlending,
  NodeMaterial,
  OneFactor,
  OneMinusSrcAlphaFactor,
} from 'three/webgpu'
import {
  AFTER_DOF,
  OWN_FOCUS,
  focusPass,
  layerBlendMode,
  layerWrite,
  separateBlending,
  transparentFocus,
  viewZWeight,
} from '../src/gpu/transparent-focus.js'
import { makeViewZTarget } from '../src/gpu/view-z-mrt.js'
import { CONTRAST_PIVOT, PICTURES } from '../src/gpu/picture.js'

const additive = () => {
  const m = new NodeMaterial()
  m.transparent = true
  m.blending = AdditiveBlending
  m.depthWrite = false
  return m
}

test('transparentFocus flags transparent Normal/Additive materials as an own cache-key property', () => {
  const flame = transparentFocus(additive())
  assert.equal(focusPass(flame), AFTER_DOF)
  // Own enumerable string: three's material cache key reads it, so a flagged
  // twin of an unflagged material never shares its program.
  assert.ok(Object.keys(flame).includes('transparentFocus'))
  const glass = transparentFocus(new MeshBasicNodeMaterial({ transparent: true }), OWN_FOCUS)
  assert.equal(focusPass(glass), OWN_FOCUS)
  assert.throws(() => transparentFocus(new MeshBasicNodeMaterial()), TypeError)
  const multiply = new MeshBasicNodeMaterial({ transparent: true, blending: MultiplyBlending })
  assert.throws(() => transparentFocus(multiply), RangeError)
  // 'own' only touches view-Z, so custom blending (Hytta's metal glass) is fine.
  const custom = new MeshBasicNodeMaterial({ transparent: true, blending: CustomBlending })
  assert.equal(focusPass(transparentFocus(custom, OWN_FOCUS)), OWN_FOCUS)
  assert.throws(() => transparentFocus(additive(), 'before-dof'), RangeError)
})

test('view-Z ownership: opaque owns, flagged transparents by alpha, after-dof only without a layer', () => {
  const plain = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false })
  const flame = transparentFocus(additive())
  const glass = transparentFocus(new MeshBasicNodeMaterial({ transparent: true }), OWN_FOCUS)
  assert.equal(viewZWeight(new MeshBasicNodeMaterial(), true, { transparents: true }), 'opaque')
  assert.equal(viewZWeight(plain, false, { transparents: true, layer: true }), 'none')
  assert.equal(viewZWeight(glass, false, { transparents: true, layer: true }), 'alpha')
  assert.equal(viewZWeight(flame, false, { transparents: true, layer: true }), 'none')
  assert.equal(viewZWeight(flame, false, { transparents: true, layer: false }), 'alpha')
  // Targets that do not opt in (screen-reflection capture, alpine lens) are unchanged.
  assert.equal(viewZWeight(glass, false, { transparents: false }), 'none')
  assert.equal(layerWrite(flame), 'colour')
  assert.equal(layerWrite(glass), 'none')
  assert.equal(layerWrite(plain), 'none')
})

test('the compact-lens target carries a premultiplied after-DOF layer', () => {
  const pass = makeViewZTarget({ colour: 'c', viewZ: 'z', transparents: true, translucency: 't' })
  assert.equal(pass.target.textures.length, 3)
  assert.equal(pass.translucency.name, 't')
  const blend = pass.mrt.getBlendMode('t')
  assert.equal(blend.blending, CustomBlending)
  assert.equal(blend.blendSrc, OneFactor)
  assert.equal(blend.blendDst, OneMinusSrcAlphaFactor)
  assert.deepEqual(layerBlendMode().blendDstAlpha, OneMinusSrcAlphaFactor)
  assert.equal(pass.mrt.getClearColor('t').a, 0)
  pass.dispose()
  // No layer unless asked: the alpine lens and the reflection capture keep two attachments.
  const plain = makeViewZTarget({ colour: 'c', viewZ: 'z' })
  assert.equal(plain.target.textures.length, 2)
  assert.equal(plain.translucency, null)
  plain.dispose()
})

test('the layer needs per-attachment blending on WebGL', () => {
  assert.equal(separateBlending({ backend: { isWebGPUBackend: true } }), true)
  assert.equal(separateBlending({ backend: { isWebGLBackend: true, drawBuffersIndexedExt: {} } }), true)
  const none = { backend: { isWebGLBackend: true, drawBuffersIndexedExt: null, extensions: { get: () => null } } }
  assert.equal(separateBlending(none), false)
})

test('every compact mode routes its effects through the shared flag', async () => {
  const lens = await readFile(new URL('../src/gpu/compact-lens.js', import.meta.url), 'utf8')
  assert.match(lens, /transparents: true/)
  assert.match(lens, /translucency: separateBlending\(renderer\)/)
  // Composited after the blur, and fed to bloom and meter.
  assert.match(lens, /rgb\.assign\(overLayer\(rgb, st\)\)/)
  assert.match(lens, /makeBloom\(renderer, composite/)
  for (const file of [
    '../src/krasj/hytta/fire-tongues.js',
    '../src/krasj/hytta/lighting.js',
    '../src/krasj/hytta/fireworks.js',
    '../src/krasj/hytta/chimney-fx.js',
    '../src/krasj/hytta/particles.js',
    '../src/krasj/hytta/casements.js',
  ]) {
    const source = await readFile(new URL(file, import.meta.url), 'utf8')
    assert.match(source, /transparentFocus\(/, file)
  }
})

test('Hytta grade: scene-linear contrast on the shared curve, bloom glows rather than hazes', () => {
  const h = PICTURES.hytta
  assert.equal(h.curve, 'neutral')
  assert.ok(h.contrast > 1 && h.contrast < 1.5)
  assert.ok(h.bloom <= 0.05)
  assert.equal(CONTRAST_PIVOT, 0.18)
  for (const name of ['main', 'fjordrush', 'pond', 'park', 'krasj', 'skistua']) assert.equal(PICTURES[name].contrast, 1)
})
