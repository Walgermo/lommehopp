import test from 'node:test'
import assert from 'node:assert/strict'
import {
  accumulateSh,
  bakeIrradianceProbes,
  createSh,
  DIELECTRIC_DIFFUSE_RESIDUAL,
  diffusePatchWeight,
  evaluateSh,
  giCapturePlan,
  giEnabled,
  hemisphereLight,
  hexToRadiance,
  pointInAabb,
  sampleProbeIrradiance,
} from '../src/gi/index.js'

test('GI defaults on for kvalitet/ultra; ytelse light; ?gi=0 debug escape', () => {
  assert.equal(giEnabled('?grafikk=kvalitet'), true)
  assert.equal(giEnabled('?grafikk=ultra'), true)
  assert.equal(giEnabled('?grafikk=ytelse'), false)
  assert.equal(giEnabled('?grafikk=kvalitet&gi=0'), false)
  assert.equal(giEnabled('?grafikk=ytelse&gi=1'), true)
  assert.equal(giEnabled('', 'kvalitet'), true)
  assert.equal(giEnabled('', 'ytelse'), false)
})

test('hemisphereLight blends sky and ground by normal.y (shader-skills)', () => {
  const up = hemisphereLight(0, 1, 0, 1, 0, 0, 0, 1, 0)
  assert.ok(up[0] > 0.9 && up[1] < 0.1)
  const down = hemisphereLight(0, -1, 0, 1, 0, 0, 0, 1, 0)
  assert.ok(down[1] > 0.9 && down[0] < 0.1)
})

test('diffusePatchWeight is zero for back-facing or distant patches', () => {
  const face = diffusePatchWeight(0, 0, 0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 1)
  assert.ok(face > 0)
  const back = diffusePatchWeight(0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 1)
  assert.equal(back, 0)
})

test('uniform white radiance projects to finite non-negative irradiance', () => {
  const sh = createSh()
  const n = 64
  const w = (4 * Math.PI) / n
  for (let i = 0; i < n; i++) {
    const z = 1 - (2 * (i + 0.5)) / n
    const r = Math.sqrt(Math.max(0, 1 - z * z))
    const phi = i * 2.399963229728653
    accumulateSh(sh, Math.cos(phi) * r, z, Math.sin(phi) * r, 1, 1, 1, w)
  }
  const up = evaluateSh(sh, 0, 1, 0)
  assert.ok(up[0] > 0.5 && up[0] < 8)
  assert.ok(Math.abs(up[0] - up[1]) < 1e-6)
})

test('bake rejects probes inside solid shells (leak prevention)', () => {
  const wall = { min: [-0.5, 0, -0.5], max: [0.5, 2, 0.5], albedo: [0.4, 0.25, 0.15] }
  assert.equal(pointInAabb(0, 1, 0, wall), true)
  const field = bakeIrradianceProbes({
    origin: [-1, 0.2, -1],
    size: [2, 2, 2],
    resolution: [3, 3, 3],
    occluders: [wall],
    sky: [0.4, 0.5, 0.7],
    ground: [0.35, 0.38, 0.4],
    bounces: 1,
    samples: 16,
  })
  // Centre cell sits inside the wall AABB → invalid.
  const mid = 1 + 3 * (1 + 3 * 1)
  assert.equal(field.valid[mid], 0)
  // A corner outside stays valid.
  assert.equal(field.valid[0], 1)
})

test('red wall bleeds more red than a grey wall at the same probe', () => {
  const opts = {
    origin: [-0.5, 0.3, -0.5],
    size: [1.2, 1.5, 1],
    resolution: [3, 2, 2],
    sky: [0.22, 0.22, 0.22],
    ground: [0.18, 0.18, 0.18],
    snowAlbedo: [0.2, 0.2, 0.2],
    bounces: 2,
    samples: 32,
  }
  const red = bakeIrradianceProbes({
    ...opts,
    occluders: [{ min: [0.55, 0, -1], max: [0.95, 2, 1], albedo: [0.95, 0.04, 0.03] }],
  })
  const grey = bakeIrradianceProbes({
    ...opts,
    occluders: [{ min: [0.55, 0, -1], max: [0.95, 2, 1], albedo: [0.25, 0.25, 0.25] }],
  })
  const redIrr = sampleProbeIrradiance(red, 0.15, 0.9, 0, 1, 0.05, 0)
  const greyIrr = sampleProbeIrradiance(grey, 0.15, 0.9, 0, 1, 0.05, 0)
  assert.ok(redIrr[0] > greyIrr[0], 'red wall raises red irradiance vs grey')
  assert.ok(redIrr[0] - redIrr[2] > greyIrr[0] - greyIrr[2], 'red–blue split grows with red albedo')
})

test('dielectric diffuse residual leaves headroom for GGX specular', () => {
  assert.ok(DIELECTRIC_DIFFUSE_RESIDUAL < 1 && DIELECTRIC_DIFFUSE_RESIDUAL > 0.9)
})

test('hexToRadiance returns linear channels in 0..2', () => {
  const c = hexToRadiance(0xffffff, 1)
  assert.ok(c.every((v) => v > 0.9 && v <= 1.01))
  const wood = hexToRadiance(0xc69460, 0.55)
  assert.ok(wood[0] > wood[2])
})

test('capture plan covers bookmarks × weather presets without GPU', () => {
  const plan = giCapturePlan()
  assert.equal(plan.length, 4 * 3)
  assert.ok(plan.every((p) => !p.query.includes('gi=') && p.controlQuery.includes('gi=0')))
})
