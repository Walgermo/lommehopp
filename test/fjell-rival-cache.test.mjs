import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildRival, rivals } from '../src/fjell-rivals.js'

test('Reloading a challenge restores the same rock review in one frame and rejects stale data', (t) => {
  const storage = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  const raf = Object.getOwnPropertyDescriptor(globalThis, 'requestAnimationFrame')
  t.after(() => {
    for (const [key, descriptor] of [
      ['sessionStorage', storage],
      ['requestAnimationFrame', raf],
    ]) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else delete globalThis[key]
    }
  })
  let raw, next
  globalThis.sessionStorage = {
    getItem: () => raw,
    setItem: (_, value) => {
      raw = value
    },
  }
  globalThis.requestAnimationFrame = (fn) => {
    next = fn
  }
  // Force one physics tick per frame. A hit must bypass every simulation tick.
  let clock = 0
  t.mock.method(performance, 'now', () => ++clock)
  function build(tape) {
    let rival,
      count = 0
    buildRival(tape, (result) => {
      rival = result
    })
    while (next) {
      const advance = next
      next = null
      advance()
      assert.ok(++count < 7202)
    }
    return { rival, count }
  }
  const tape = rivals.rock[0]
  const cold = build(tape)
  assert.equal(cold.count, cold.rival.ticks + 1)
  assert.ok(cold.rival.cross.air > 0 && cold.rival.launch > 0)
  assert.deepEqual(build(tape), {
    count: 1,
    rival: JSON.parse(JSON.stringify(cold.rival)),
  })
  const valid = JSON.parse(raw)
  raw = JSON.stringify({ ...valid, key: 'previous deployment' })
  assert.deepEqual(build(tape), cold)
  raw = JSON.stringify({ ...valid, cross: null })
  globalThis.sessionStorage.setItem = () => {
    throw new Error('quota')
  }
  assert.deepEqual(build(tape), cold)
  raw = JSON.stringify(valid)
  assert.equal(build(rivals.drop[0]).rival.start, rivals.drop[0][0])
})
