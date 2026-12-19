import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three/webgpu'
import { uniform, texture } from 'three/tsl'
import {
  makeSkyDomeMaterial,
  makeSummitMaterial,
  makeCoastMaterial,
  makeFjordMaterial,
} from '../src/alpine-materials.js'

function stubSky() {
  const placeholder = new T.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1)
  placeholder.needsUpdate = true
  return {
    scatterMap: texture(placeholder),
    daylight: uniform(new T.Vector3(0, 1, 0)),
    night: uniform(0),
    weather: uniform(new T.Vector3()),
    solar: uniform(new T.Vector3(0, 1, 0)),
    lunar: uniform(new T.Vector3(0, -1, 0)),
    radii: uniform(new T.Vector2(0.0045, 0.0045)),
  }
}

test('horizon NodeMaterials opt out of scene fog (clear-day whiteout guard)', () => {
  // Regression: after WebGPU migration, NodeMaterial.fog defaults true while
  // the previous ShaderMaterial path defaulted false. Scene FogExp2 then
  // replaces the entire sky dome with haze colour.
  const baseline = new T.NodeMaterial()
  assert.equal(baseline.fog, true)

  const sky = stubSky()
  const seconds = uniform(0)
  const layer = uniform(0)
  const strata = texture(new T.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1))
  const mirrored = new T.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1)

  for (const mat of [
    makeSkyDomeMaterial(sky, seconds),
    makeSummitMaterial(sky, seconds, layer),
    makeCoastMaterial(sky, seconds, strata),
    makeFjordMaterial(sky, seconds, mirrored),
  ]) {
    assert.equal(mat.fog, false)
  }
})

test('summit horizon ridges stay DoubleSide for the chase and photo cameras', () => {
  const sky = stubSky()
  const mat = makeSummitMaterial(sky, uniform(0), uniform(0))
  assert.equal(mat.side, T.DoubleSide)
})
