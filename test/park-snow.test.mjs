import test from 'node:test'
import assert from 'node:assert/strict'
import { Scene } from 'three'
import { floodlights } from '../src/park/lighting.js'
import { createRun, HZ, height, length, lips, step } from '../src/park/physics.js'
import { compression, grain, landingLoad, pisteHistory } from '../src/park/snow.js'

function advance(r, until, input = () => 0) {
  while (!until() && !r.done) step(r, input())
  assert.ok(until())
}

test('Tre landinger måler støtet før farten langs bakken overtar', () => {
  const r = createRun()
  for (let i = 0; i < 3; i++) {
    advance(r, () => r.landings.length > i)
    const hit = r.landings[i]
    assert.ok(hit.s <= r.s && r.s - hit.s < hit.v / HZ)
    assert.ok(hit.time <= r.tick / HZ && r.tick / HZ - hit.time < 1 / HZ)
    assert.ok(hit.impact > (r.landings[i - 1]?.impact || 0))
    assert.equal(hit.skid, 0)
    const atTouch = compression(r)
    advance(r, () => r.tick === r.landedAt + 10)
    assert.ok(compression(r) > atTouch)
    advance(r, () => r.tick === r.landedAt + HZ)
    assert.ok(compression(r) < 0.001)
  }
})

test('Ingen snøsprut fra svevet, bare fra snøen ved reell kontakt', () => {
  const r = createRun()
  const p = {}
  const sample = (burst) => grain(p, r, burst, 0.1, 0.84, 0.21, 0.9)
  advance(r, () => r.flight > 0.5)
  assert.equal(sample(false), false)
  assert.equal(sample(true), false)
  advance(r, () => r.landings.length === 1)
  assert.equal(sample(false), false)
  advance(r, () => r.tick === r.landedAt + 12)
  assert.ok(sample(true))
  assert.ok(p.y > height(-p.z))
  assert.ok(-p.z < r.s)
  const expected = { ...p }
  assert.ok(sample(true))
  assert.deepEqual(p, expected)
})

test('Et fall fortrenger mer snø og etterlater et bredt spor helt fram til oppreisning', () => {
  const r = createRun()
  advance(
    r,
    () => r.crash > 0,
    () => (r.flight < 0.5 ? 2 : 0),
  )
  const hit = r.landings[0]
  assert.ok(landingLoad(hit) > landingLoad({ ...hit, crash: false }))
  advance(r, () => r.crash === 0)
  assert.equal(hit.skid, r.s - hit.s)
  const length = hit.skid
  step(r, 0)
  assert.equal(hit.skid, length)
})

test('To lys følger bakken uten sprang fra første til siste meter, med enklere lys på mobil', () => {
  for (const low of [false, true]) {
    const scene = new Scene()
    const update = floodlights(
      scene,
      (_, s) => height(s),
      () => {},
      null,
      null,
      low,
    )
    const lights = scene.children.filter((object) => object.isSpotLight)
    assert.equal(lights.length, 2)
    assert.ok(lights.every((light) => light.castShadow === !low))
    let previous
    for (let s = 0; s <= length; s += 0.5) {
      update(s)
      assert.ok(lights.some((light) => light.intensity > 0 && Math.abs(-light.position.z - s) <= 7))
      for (const [index, light] of lights.entries()) {
        if (previous && previous[index].z !== light.position.z)
          assert.ok(previous[index].intensity < 2 && light.intensity < 2)
      }
      previous = lights.map((light) => ({ z: light.position.z, intensity: light.intensity }))
    }
  }
})

test('Sporet pakkes mellom forsøk, med åpne svev og ny snø ved neste besøk', () => {
  const r = createRun()
  const snow = pisteHistory()
  const sample = (s, channel = 0) => snow.data[Math.floor((s / length) * snow.data.length / 4) * 4 + channel]
  advance(r, () => r.flight > 0.5)
  snow.record(r)
  const first = sample(20)
  assert.ok(first > 0)
  assert.equal(sample(lips[0] + 1), 0)
  advance(r, () => r.done)
  snow.record(r)
  assert.ok(sample(20) > first)
  for (const [i, hit] of r.landings.entries()) {
    assert.equal(sample((lips[i] + hit.s) / 2), 0)
    assert.ok(sample(hit.s + 0.5, 1) > 0)
    assert.equal(sample(hit.s + 0.5, 2), 0)
  }
  for (let i = 0; i < 20; i++) snow.record(r)
  assert.equal(sample(20), 255)
  assert.ok(pisteHistory().data.every((v) => v === 0))
  snow.clear()
  assert.ok(snow.data.every((v) => v === 0))
})

test('Avbrutt fall etterlater bare merker fram til der hopperen kom', () => {
  const r = createRun()
  const snow = pisteHistory()
  advance(r, () => r.landings[0]?.skid > 2, () => (r.flight < 0.5 ? 2 : 0))
  snow.record(r)
  const at = (s) => Math.floor((s / length) * snow.data.length / 4) * 4
  assert.ok(snow.data[at(r.s - 1) + 2] > 0)
  assert.ok(snow.data.subarray(at(r.s + 0.1)).every((v) => v === 0))
})
