import { test } from 'node:test'
import assert from 'node:assert/strict'
import { snowField, slideMusicLevel } from '../src/sluff-sound.js'

const grain = { x: 0, s: 10, v: 4, vx: 0, weight: 1, mass: 1 }
function hear(p = {}, yaw = 0, headY = 1) {
  const field = snowField({ x: 0, y: headY, z: -12 }, yaw)
  field.add({ ...grain, ...p }, 0)
  return field.mix()
}
test('Snø bak, foran og på tvers lokaliseres i hopperens retning', () => {
  const [l, r] = hear()
  assert.ok(l.z > 0 && r.z > 0 && l.x < 0 && r.x > 0)
  assert.equal(l.level, r.level)
  assert.ok(hear({ s: 14 })[0].z < 0)
  const left = hear({ x: -1 })
  assert.ok(left[0].level > left[1].level)
  const turned = hear({}, Math.PI / 2)
  assert.ok(turned[0].level < turned[1].level)
  assert.ok(Math.abs(turned[1].z) < 1e-10)
})
test('Rumling vokser med masse, fart og nærhet, og svekkes også ved svev', () => {
  const [a] = hear()
  for (const p of [{ mass: 2 }, { weight: 2 }, { v: 6 }, { s: 11 }]) {
    assert.ok(hear(p)[0].level > a.level)
  }
  assert.ok(hear({ s: -4 })[0].presence < a.presence)
  assert.ok(hear({}, 0, 6)[0].level < a.level)
  assert.deepEqual(hear({ rest: true }), [null, null])
  assert.deepEqual(hear({ v: 0 }), [null, null])
})
test('Samme masse gir samme miks uavhengig av antall korn', () => {
  const field = snowField({ x: 0, y: 1, z: -12 }, 0)
  for (let i = 0; i < 8; i++) field.add({ ...grain, weight: 1 / 8 }, 0)
  assert.ok(Math.abs(field.mix()[0].level - hear()[0].level) < 1e-10)
})

test('Musikken gir gradvis plass til skredet og vender tilbake når snøen stanser', () => {
  const volume = (p) => slideMusicLevel(hear({ weight: 7, v: 7, ...p }))
  assert.equal(slideMusicLevel(), 1)
  assert.equal(volume({ s: -60 }), 1)
  assert.equal(volume({ rest: true }), 1)
  assert.ok(volume({ s: 3 }) > volume({ s: 7 }) && volume({ s: 7 }) > volume({ s: 11 }))
  assert.ok(volume({ weight: 2 }) > volume({ weight: 7 }))
  assert.ok(volume({ weight: 100 }) > 0.17 && volume({ weight: 100 }) < 0.18)
  assert.equal(volume({ x: 1 }), volume({ x: -1 }))
})
