import test from 'node:test'
import assert from 'node:assert/strict'
import { createRun, step } from '../src/park/physics.js'
import { intensity, fans, clapCount, makeApplause } from '../src/park/crowd.js'

function jumps(mask, hold) {
  const r = createRun()
  while (!r.done) step(r, r.flight < hold ? mask : 0)
  return r.results
}

test('Bare landede triks gir applaus. Flere klapper ved bedre stil, kombinasjoner og serier', () => {
  assert.equal(intensity(undefined), 0)
  assert.equal(intensity(jumps(0, 0)[0]), 0)
  assert.equal(intensity(jumps(2, 0.5)[0]), 0)
  const levels = [jumps(2, 0.78)[0], jumps(2, 0.85)[0], jumps(2, 1)[0], ...jumps(6, 0.9)].map(intensity)
  let prior = 0
  for (const level of levels) {
    const support = fans.filter((fan) => clapCount(fan, level) > 0).length
    assert.ok(support > prior && support <= fans.length)
    prior = support
  }
  assert.equal(
    intensity({ points: 5000, quality: 'Perfekt', flips: 3, spins: -3, multiplier: 2, variety: true }),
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
  const first = Math.min(...fans.map((f) => f.delay))
  const last = Math.max(...fans.map((f) => f.delay + (clapCount(f, 1) - 1) * f.period))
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
