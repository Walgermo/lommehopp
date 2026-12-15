import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { fallMeter } from '../src/fall.js'
import { METRE } from '../src/physics.js'

// A rigid fixture over a level plane. Distances here are in centimetres.
function fixture(separate = true) {
  function joint(x, offset, metal = false) {
    return {
      pos: new Vector3(x, offset, 0),
      offset,
      v: new Vector3(0, 0, -1),
      n: new Vector3(0, 1, 0),
      radius: 0.1,
      impact: 0,
      ground: 0,
      metal,
    }
  }
  const by = {
    belly: joint(0, 0.5),
    neck: joint(0, 1.5),
    hipL: joint(-0.2, 0),
    hipR: joint(0.2, 0),
    shoulderL: joint(-0.3, 1),
    shoulderR: joint(0.3, 1),
    ski: joint(0, 0, true),
  }
  const meter = fallMeter(by, { impact: 0, separate }, {})
  return (height, steps, blocked = false) => {
    for (let i = 0; i < steps; i++) {
      for (const p of Object.values(by)) {
        p.pos.y = p.radius + p.offset + (p.metal ? 0 : height / (100 * METRE))
        p.pos.z -= 1 / (100 * METRE)
        p.probeX = p.pos.x
        p.probeZ = p.pos.z
        p.contact = p.metal || height === 0
      }
      by.belly.wall = blocked
      meter.sample()
    }
    return meter.score()
  }
}
test('Luftbonus summerer vannrett lengde, bruker én makshøyde og utelater glidning og løs ski', () => {
  const move = fixture()
  move(8, 10)
  move(0, 60)
  const result = move(4, 6)
  assert.equal(result.heightCm, 8)
  assert.equal(result.airCm, 16)
  assert.equal(result.airBonus, 16)
})
test('Kontakt med fast ski eller stein og små vibrasjoner gir ingen luftbonus', () => {
  assert.equal(fixture(false)(8, 10).airBonus, 0)
  assert.equal(fixture()(8, 10, true).airBonus, 0)
  assert.equal(fixture()(0.4, 30).airBonus, 0)
  assert.equal(fixture()(8, 2).airBonus, 0)
})
