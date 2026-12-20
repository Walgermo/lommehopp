import test from 'node:test'
import assert from 'node:assert/strict'
import { createRun, step } from '../src/park/physics.js'
import {
  intensity,
  fans,
  clapCount,
  makeApplause,
  reactionDelay,
  stands,
} from '../src/park/crowd.js'

function jumps(mask, hold) {
  const r = createRun()
  while (!r.done) step(r, r.flight < hold ? mask : 0)
  return r.results
}

test('Bare landede triks gir applaus. Flere klapper ved bedre stil, kombinasjoner og serier', () => {
  assert.equal(intensity(undefined), 0)
  assert.equal(intensity(jumps(0, 0)[0]), 0)
  assert.equal(intensity(jumps(2, 0.5)[0]), 0)
  const levels = [jumps(2, 0.78)[0], jumps(2, 0.85)[0], jumps(2, 1)[0], ...jumps(6, 0.9)].map(
    intensity,
  )
  let prior = 0
  for (const level of levels) {
    const support = fans.filter((fan) => clapCount(fan, level) > 0).length
    assert.ok(support > prior && support <= fans.length)
    prior = support
  }
  assert.equal(
    intensity({
      points: 5000,
      quality: 'Perfekt',
      flips: 3,
      spins: -3,
      multiplier: 2,
      variety: true,
    }),
    1,
  )
})

test('Første klapp kommer etter landing. Selv den siste votten får plass i stereolyden', () => {
  const ctx = {
    createBuffer(channels, length, sampleRate) {
      const data = Array.from({ length: channels }, () => new Float32Array(length))
      return { getChannelData: (i) => data[i], length, sampleRate, channels }
    },
  }
  const applause = makeApplause(ctx)
  const sound = applause(1, 11, 20)
  assert.equal(sound.channels, 2)
  const first = Math.min(...fans.map((f) => reactionDelay(f, 11)))
  const last = Math.max(...fans.map((f) => reactionDelay(f, 11) + (clapCount(f, 1) - 1) * f.period))
  assert.ok(last + 0.115 <= sound.length / sound.sampleRate)
  for (const side of [0, 1]) {
    const x = sound.getChannelData(side)
    assert.ok(x.every(Number.isFinite))
    assert.ok(x.subarray(0, first * sound.sampleRate).every((v) => v === 0))
    assert.ok(x.subarray(Math.round(last * sound.sampleRate)).some((v) => v !== 0))
    assert.ok(
      applause(0, 10, 16)
        .getChannelData(side)
        .every((v) => v === 0),
    )
  }
})

test('A stand stays in one batch and freezes the impact wave with reduced motion', async () => {
  const { spectators } = await import('../src/park/spectators.js')
  assert.ok(reactionDelay(fans[0], 0) < reactionDelay(fans.at(-1), 0))
  assert.ok(reactionDelay(fans[0], 43) > reactionDelay(fans.at(-1), 43))
  for (const compact of [true, false]) {
    const meshes = []
    const pose = spectators({ add: (m) => meshes.push(m) }, compact, () => 0)
    assert.equal(meshes.length, stands.length)
    const m = meshes[0]
    assert.ok((m.count * m.geometry.index.count) / 3 <= fans.length * 14 * (compact ? 36 : 80))
    const run = { s: 78, results: [{ crash: true }], landings: [{ s: 78 }] }
    const sample = (age, reduced = false) => {
      pose(run, age, reduced)
      return m.instanceMatrix.array.slice()
    }
    const start = sample(0)
    assert.ok(start.every(Number.isFinite))
    const recoil = sample(0.5)
    assert.notDeepEqual(recoil, start)
    assert.deepEqual(sample(2), start)
    assert.deepEqual(sample(0.5), recoil)
    const still = sample(0.4, true)
    run.s += 7
    assert.deepEqual(sample(0.8, true), still)
  }
})
