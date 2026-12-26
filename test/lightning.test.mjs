import assert from 'node:assert/strict'
import test from 'node:test'
import { float, vec3 } from 'three/tsl'
import { lightning, lightningEnabled } from '../src/gpu/lightning.js'

test('a sky fork requires explicit opt-in and daytime overcast', () => {
  assert.equal(lightningEnabled('?vaer=skyet&lyn=1'), true)
  for (const query of ['', '?lyn=1', '?vaer=skyet', '?vaer=skyet&lyn=0', '?vaer=sol&lyn=1',
    '?vaer=sno&lyn=1', '?vaer=skyet&lyn=1&natt=1', '?vaer=skyet&lyn=1&dag=1']) {
    assert.equal(lightningEnabled(query), false, query)
  }
})

test('build the static bolt for a park sky ray', () => {
  assert.equal(lightning(vec3(-0.97, 0.2, 0.1), float(0.002), vec3(1), float(0.5)).isNode, true)
})
