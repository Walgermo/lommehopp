import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pondWaterReflectionMode, pondWaterCalm, buildWaterMaterial } from '../src/pond/water.js'
import { mirrorsDisabled } from '../src/gpu/planar-mirror.js'
import { uniform, texture } from 'three/tsl'
import * as T from 'three/webgpu'

test('pondWaterReflectionMode picks ssr for kvalitet/ultra when mirrors allowed', () => {
  assert.equal(mirrorsDisabled(), false)
  assert.equal(pondWaterReflectionMode(1), 'ssr')
  assert.equal(pondWaterReflectionMode(2), 'ssr')
})

test('pondWaterReflectionMode picks sky for ytelse (no SSR Loop compiled)', () => {
  assert.equal(pondWaterReflectionMode(0), 'sky')
})

test('pondWaterCalm stays still until the ski hits the water', () => {
  assert.equal(pondWaterCalm(null), 1)
  assert.equal(pondWaterCalm({ entryAt: 0 }), 1)
  assert.equal(pondWaterCalm({ entryAt: 240 }), 0)
})

function stubUniforms() {
  const tex = new T.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1)
  tex.needsUpdate = true
  const depth = new T.DepthTexture(1, 1, T.UnsignedIntType)
  return {
    time: uniform(0),
    field: texture(tex),
    size: uniform(new T.Vector2(8, 8)),
    detail: texture(tex),
    sun: uniform(new T.Vector3()),
    gates: Array.from({ length: 5 }, () => uniform(new T.Vector3())),
    ski: uniform(new T.Vector4()),
    peaks: texture(tex),
    reflected: texture(tex),
    projection: uniform(new T.Matrix4()),
    weight: uniform(0),
    ssrColour: texture(tex),
    ssrDepth: texture(depth),
    ssrViewProj: uniform(new T.Matrix4()),
    ssrNearFar: uniform(new T.Vector2(0.07, 5700)),
    ssrWeight: uniform(0),
    calm: uniform(1),
  }
}

test('buildWaterMaterial stamps specialized reflection mode on userData', () => {
  const u = stubUniforms()
  const ssr = buildWaterMaterial(u, { reflection: 'ssr' })
  const sky = buildWaterMaterial(u, { reflection: 'sky' })
  const planar = buildWaterMaterial(u, { reflection: 'planar' })
  assert.equal(ssr.userData.pondReflection, 'ssr')
  assert.equal(sky.userData.pondReflection, 'sky')
  assert.equal(planar.userData.pondReflection, 'planar')
  ssr.dispose()
  sky.dispose()
  planar.dispose()
})
