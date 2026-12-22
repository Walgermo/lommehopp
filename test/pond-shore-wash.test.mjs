import test from 'node:test'
import assert from 'node:assert/strict'
import { createWaveFieldCPU, pondWaveGrid } from '../src/gpu/wave-field.js'
import { ENTRY, EXIT, HALF_WIDTH, height } from '../src/pond/physics.js'
import { SHORE, createShoreField, shoreAt, shoreGround, shorePoint } from '../src/pond/shore-field.js'
import { createPondWake, stepWithTrail } from '../src/pond/wake.js'
import { courseRun } from '../src/pond/physics.js'
import { demoMask } from './pond-demo.mjs'

const { cols, cells, from, step } = SHORE
// How far outside the waterline the sheet reaches in one column.
function reach(field, x, s) {
  const o = Math.floor(shoreAt(x, s).c) * cells
  let far = 0
  for (let k = 0; k < cells; k++) if (field.depth[o + k] > 0.005) far = Math.max(far, from + (k + 0.5) * step)
  return far
}
function play(interval, until = () => false, mask = demoMask) {
  const waves = createWaveFieldCPU(pondWaveGrid(0))
  const shore = createShoreField()
  const wake = createPondWake(waves, { step: (t, r) => shore.step(waves, t, r) })
  const r = courseRun('classic')
  while (!r.done && !until(r)) {
    stepWithTrail(r, mask(r))
    if (r.tick % interval === 0) wake.update(r)
  }
  wake.update(r)
  return { shore, r }
}

test('columns follow the waterline once around without a gap', () => {
  for (let c = 0.5; c < cols; c++) {
    for (const d of [0.05, 1.3]) {
      const at = shoreAt(...shorePoint(c, d))
      const gap = Math.abs(at.c - c) % cols
      assert.ok(Math.min(gap, cols - gap) < 1e-6 && Math.abs(at.d - d) < 1e-6, `column ${c}`)
    }
  }
})

test('the snow stays under the skis and dips below the pond', () => {
  for (let x = 1 - HALF_WIDTH; x <= HALF_WIDTH - 1; x += 0.37) {
    for (const s of [ENTRY - 2, ENTRY - 0.5, EXIT + 0.3, EXIT + 1, EXIT + 2.5]) {
      assert.ok(shoreGround(x, s) - height(s) < 0.035, `bump at ${x}, ${s}`)
    }
    assert.ok(shoreGround(x, ENTRY + 0.5) < -0.1)
  }
  assert.ok(shoreGround(0, (ENTRY + EXIT) / 2) < -1.4)
})

test('a still pond never wets the snow', () => {
  const shore = createShoreField()
  const start = shore.depth.slice()
  shore.pack()
  for (let t = 0; t < 240; t += 2) shore.step({ level: () => 0 }, t, null)
  assert.deepEqual(shore.depth, start)
  assert.equal(shore.pack(), false, 'nothing to upload')
  assert.ok(shore.wet.every((w) => w === 0))
})

test('a wave runs up, turns, drains back and leaves wet snow and foam', () => {
  const shore = createShoreField()
  const c = Math.floor(shoreAt(0, EXIT + 0.01).c) * cells
  const path = []
  let foam = 0
  for (let n = 0; n < 900; n++) {
    shore.step({ level: () => (n < 14 ? 0.03 : 0) }, n * 2, null)
    path.push(reach(shore, 0, EXIT + 0.01))
    foam = Math.max(foam, ...shore.stranded.subarray(c, c + cells))
  }
  const top = Math.max(...path)
  assert.ok(top > 0.6 && top < 2.6, `run-up ${top}`)
  assert.ok(path.indexOf(top) > 14, 'momentum carries it on after the wave')
  assert.ok(path.at(-1) < 0.3 * top, 'the sheet returns')
  assert.ok(foam > 0.1)
  const k = c + Math.floor((top - from) / step) - 1
  assert.ok(shore.wet[k] > 0.3, 'the snow stays damp')
  assert.ok(shore.depth.every((h) => h >= 0 && h < 0.5) && shore.speed.every(Number.isFinite))
})

test('the wake follows the skis up the ramp and also reaches both banks', () => {
  const after = (ticks) => (r) => r.exitAt && r.tick >= r.exitAt + ticks
  const soon = play(2, after(36))
  assert.ok(reach(soon.shore, soon.r.x, EXIT + 0.01) > 0.9, 'the tongue is behind the skis')
  assert.ok(reach(soon.shore, 8, EXIT + 0.01) < 0.3, 'and only there')
  const wetBank = (x) => {
    for (let s = ENTRY + 10; s < EXIT - 20; s += 0.25) {
      const o = Math.floor(shoreAt(x, s).c) * cells
      if (soon.shore.wet[o + 5] > 0.2) return true
    }
    return false
  }
  assert.ok(wetBank(-HALF_WIDTH - 0.01) && wetBank(HALF_WIDTH + 0.01))
})

test('the wash is the same at every draw rate and clears on reset', () => {
  const until = (r) => r.exitAt && r.tick >= r.exitAt + 48
  const a = play(2, until).shore
  const b = play(24, until).shore
  assert.deepEqual(a.depth, b.depth)
  assert.deepEqual(a.stranded, b.stranded)
  a.reset()
  assert.deepEqual(a.depth, createShoreField().depth)
  assert.ok(a.wet.every((w) => w === 0))
})
