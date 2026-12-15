import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRun, step, LENGTH, height, gate } from '../src/physics.js'
import { finishZoom, slideAt, skateTime, raceTerrain } from '../src/finish.js'
import { reaction } from '../src/impact-sound.js'
import { collision } from '../src/fall.js'
function race(x) {
  const r = createRun(x)
  while (r.status === 'running') step(r, 0)
  return r
}
test('Saktefilm og zoom har samme startpunkt. Terrenget er identisk gjennom målporten.', () => {
  assert.equal(finishZoom(LENGTH - 11), 0)
  assert.equal(finishZoom(LENGTH - 5.5), 0.5)
  assert.equal(finishZoom(LENGTH), 1)
  for (let x = -11; x <= 11; x += 0.5)
    for (const s of [LENGTH - 11, LENGTH, LENGTH + 1]) {
      assert.equal(raceTerrain.height(x, s), height(x, s))
    }
})
test('Sladden ved begge sider av porten endrer aldri sluttiden og stopper uten tilbakeslag', () => {
  for (const x of [0, 6, -4, 1]) {
    const f = race(x)
    const frozen = structuredClone(f)
    assert.equal(f.status, 'finished')
    if (!x) assert.equal(f.ms, 6343)
    let prev = f
    for (let i = 0; i < 200; i++) {
      const free = slideAt(f, skateTime(i / 60))
      assert.equal(free.ms, f.ms)
      assert.ok(free.s >= prev.s)
      assert.ok(Number.isFinite(free.y))
      prev = free
    }
    assert.equal(prev.v, 0)
    assert.equal(prev.vx, 0)
    assert.equal(prev.vy, 0)
    assert.ok(prev.stoppedFor > 0.49)
    assert.ok(Math.sign(prev.yaw) === Math.sign(gate - f.x))
    assert.ok(Math.abs(prev.yaw) > 1.42)
    assert.deepEqual(f, frozen)
    assert.deepEqual(slideAt(frozen, 0.84), slideAt(f, 0.84))
  }
})
test('Streif, sammenstøt og frontkollisjon har forskjellige rop. Bom uten treff er stille.', () => {
  for (const [x, level] of [
    [-7.5, 0],
    [5, 1],
    [-9, 2],
  ]) {
    const r = race(x)
    const result = reaction(r, collision(r))
    assert.equal(result.level, level)
    assert.equal(result.voice, reaction(structuredClone(r), collision(r)).voice)
  }
  assert.equal(reaction({}, null), null)
})
