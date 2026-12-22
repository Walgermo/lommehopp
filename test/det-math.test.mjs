// Accuracy and engine independence of the opt-in deterministic Math.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import * as det from '../src/core/det-math.js'
import { hashState } from '../src/core/state-hash.js'

const bits = new DataView(new ArrayBuffer(16))
function ulps(a, b) {
  if (Object.is(a, b) || (a !== a && b !== b)) return 0
  bits.setFloat64(0, a)
  bits.setFloat64(8, b)
  return Math.abs(Number(bits.getBigInt64(0) - bits.getBigInt64(8)))
}
let seed = 12345
const rnd = () => ((seed = (seed * 16807) % 2147483647), seed / 2147483647)
const domains = {
  sin: () => (rnd() - 0.5) * 2000,
  cos: () => (rnd() - 0.5) * 2000,
  exp: () => (rnd() - 0.5) * 80,
  expm1: () => (rnd() - 0.5) * 6,
  atan: () => (rnd() - 0.5) * (rnd() < 0.5 ? 4 : 400),
  acos: () => rnd() * 2 - 1,
}

for (const [name, sample] of Object.entries(domains))
  test(`det ${name} ligger innen 1 ulp av Math.${name}`, () => {
    let worst = 0
    for (let i = 0; i < 50000; i++) {
      const x = sample()
      worst = Math.max(worst, ulps(det[name](x), Math[name](x)))
    }
    assert.ok(worst <= 1, name + ' ' + worst)
  })

// Math.tanh is no yardstick: it differs between platforms and is itself up to
// about 2.1 ulp off, as is the fdlibm algorithm in det.tanh. So tanh is held to
// exact values instead. Each row of det-tanh.json is [x, t, r]: t is the double
// nearest to tanh(x) and r the remainder in ulps, so the true value is t + r ulp.
// They were computed with Python's decimal module as (e^2x - 1) / (e^2x + 1) at
// 60 digits (90 digits round to the same doubles). The inputs are 1000 evenly
// picked from 50 000 random x in (-6, 6), every one of those 50 000 where det.tanh
// is more than 1.5 ulp off, and the worst x found in a wider search (2.09 ulp).
test('det tanh ligger innen 2,5 ulp av eksakte verdier', () => {
  const rows = JSON.parse(readFileSync(new URL('./fixtures/det-tanh.json', import.meta.url), 'utf8'))
  assert.ok(rows.length > 1000)
  for (const [x, t, r] of rows) {
    bits.setFloat64(0, Math.abs(t))
    bits.setBigInt64(0, bits.getBigInt64(0) + 1n)
    const ulp = bits.getFloat64(0) - Math.abs(t)
    const error = Math.abs((det.tanh(x) - t) / ulp - r)
    assert.ok(error <= 2.5, `tanh(${x}) ${error}`)
  }
})

test('det atan2, hypot og pow ligger innen 1 ulp', () => {
  let worst = [0, 0, 0]
  for (let i = 0; i < 50000; i++) {
    const y = (rnd() - 0.5) * 50,
      x = (rnd() - 0.5) * 50,
      z = (rnd() - 0.5) * 5
    worst[0] = Math.max(worst[0], ulps(det.atan2(y, x), Math.atan2(y, x)))
    worst[1] = Math.max(
      worst[1],
      ulps(det.hypot(y, x, z), Math.hypot(y, x, z)),
      ulps(det.hypot(y, x), Math.hypot(y, x)),
    )
    const base = rnd() * 30,
      power = rnd() < 0.5 ? Math.floor((rnd() - 0.5) * 16) : (rnd() - 0.5) * 12
    worst[2] = Math.max(worst[2], ulps(det.pow(base, power), base ** power))
  }
  assert.ok(
    worst.every((w) => w <= 1),
    String(worst),
  )
})

test('Spesialverdier følger ECMAScript', () => {
  const specials = [0, -0, Infinity, -Infinity, NaN, 1, -1, 1e-310, -1e-310, 5e-324, 1e300, -1e300, 0.5, -0.5]
  for (const name of ['sin', 'cos', 'exp', 'expm1', 'tanh', 'atan', 'acos'])
    for (const x of specials) {
      if (name !== 'exp' && name !== 'expm1' && Math.abs(x) === 1e300) continue
      assert.ok(
        Object.is(det[name](x), Math[name](x)) || ulps(det[name](x), Math[name](x)) <= 1,
        `${name}(${x})`,
      )
    }
  for (const y of specials)
    for (const x of specials) {
      assert.ok(ulps(det.atan2(y, x), Math.atan2(y, x)) <= 1, `atan2(${y}, ${x})`)
      assert.ok(ulps(det.pow(x, y), x ** y) <= 1, `pow(${x}, ${y})`)
      assert.ok(Object.is(det.hypot(x, y), Math.hypot(x, y)), `hypot(${x}, ${y})`)
    }
  assert.equal(det.hypot(), 0)
  assert.ok(Object.is(det.pow(-0, -3), -Infinity) && Object.is(det.pow(-8, 1 / 3), NaN))
  assert.ok(Object.is(det.pow(1, NaN), NaN) && Object.is(det.pow(-1, Infinity), NaN))
})

// Built only from IEEE-exact operations, so these bits can never change with
// the engine, its version or the CPU. Bun (JavaScriptCore) and Chrome 158 were
// checked against this pin; see docs/DETERMINISM.md.
test('det-math gir samme bitmønster i alle motorer (festet hash)', () => {
  const out = []
  for (let i = 0; i < 4096; i++) {
    const x = (i - 2048) * 0.123456789 + i / 7
    out.push(det.sin(x), det.cos(x), det.exp(x / 40), det.expm1(x / 300), det.tanh(x / 90), det.atan(x))
    out.push(det.atan2(x, 17 - i / 99), det.acos(Math.max(-1, Math.min(1, x / 300))), det.hypot(x, i, 0.5))
    out.push(det.pow(Math.abs(x) + 0.5, 3), det.pow(i / 512 + 0.01, 0.8), det.pow(1.5, x / 50))
  }
  assert.equal(hashState(out), '82eb4a54c440ddb1')
})

test('installDetMath bytter og gjenoppretter Math', () => {
  const target = { sin: Math.sin, pow: Math.pow }
  const restore = det.installDetMath(target)
  assert.equal(target.sin, det.sin)
  assert.equal(target.pow, Math.pow, 'pow is opt-in')
  restore()
  assert.equal(target.sin, Math.sin)
  det.installDetMath(target, { withPow: true })()
  assert.equal(target.pow, Math.pow)
})
