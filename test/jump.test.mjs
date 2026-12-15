import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createJump, stepJump, EDGE, HILL, profile } from '../src/jump.js'
import { collision } from '../src/fall.js'
function fly(start, sats = Infinity, trim = 0) {
  const r = createJump(start)
  while (r.status === 'running' && r.tick < 3600) {
    const dir = r.took
      ? Math.abs(r.angle) < Math.abs(trim)
        ? Math.sign(trim)
        : 0
      : r.s >= sats * HILL && r.trigger === null
        ? 2
        : 0
    stepJump(r, dir)
  }
  assert.notEqual(r.status, 'running')
  assert.ok(r.cm > 0 && r.cm < 480)
  assert.equal(r.cm, Math.round(8 * (r.s - EDGE)))
  assert.equal(r.y, profile(r.s))
  return r
}
test('Et godt timet fraspark gir mer lengde. Riktig vinkel gir ytterligere løft', () => {
  const glide = fly(0),
    good = fly(0, 62.9),
    trim = fly(0, 62.9, -0.37)
  assert.equal(trim.status, 'finished')
  assert.ok(glide.cm < good.cm && good.cm < trim.cm && trim.cm > 288)
  assert.deepEqual(trim, fly(0, 62.9, -0.37))
  assert.ok(fly(0, 62.9, -1).cm < trim.cm)
  assert.ok(fly(9).cm > fly(-9).cm)
})
test('Alle 19 startbommer gir muligheter til å lande og falle', () => {
  const results = []
  for (let gate = -9; gate <= 9; gate++) {
    assert.equal(fly(gate).status, 'finished')
    for (const press of [52, 59, 63, 65, Infinity]) {
      for (const trim of [-0.9, -0.57, -0.37, 0, 0.31, 0.77]) results.push(fly(gate, press, trim))
    }
  }
  const valid = results.filter((r) => r.status === 'finished')
  const crashes = results.filter((r) => r.status === 'crash')
  assert.ok(crashes.every((r) => collision(r)?.separate))
  assert.ok(crashes.length >= 19)
  console.log(
    JSON.stringify({
      attempts: results.length,
      standing: valid.length,
      bestCm: Math.max(...valid.map((r) => r.cm)),
    }),
  )
})
