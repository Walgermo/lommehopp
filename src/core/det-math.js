// Opt-in deterministic replacements for the transcendental Math functions the
// simulations call. ECMAScript leaves Math.sin/cos/exp/tanh/atan/atan2/hypot
// "implementation-approximated", and V8, JavaScriptCore and SpiderMonkey do
// differ in the last bit. These are ports of FreeBSD msun (fdlibm, Sun
// Microsystems, freely redistributable) using only + - * /, sqrt and exact
// bit manipulation, all of which IEEE 754 makes identical in every engine.
// JavaScript forbids fused multiply-add contraction, so the result is the
// same bit pattern everywhere. The tests hold each function within 1 ulp of
// Math.*, except tanh: within 2.5 ulp of the exact value (worst found 2.09).
// V8 implements these functions with the same fdlibm code, so under Node and
// Chromium the results equal Math.* bit for bit; hypot follows V8's own
// algorithm for the same reason.
//
// NOT used by the live physics: switching would change today's replays. See
// docs/DETERMINISM.md for what a switch involves.
// Word access through aliased typed arrays (exact; faster than DataView).
const f64 = new Float64Array(1),
  u32 = new Uint32Array(f64.buffer),
  i32 = new Int32Array(f64.buffer)
const HI = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1 ? 1 : 0,
  LO = 1 - HI
const high = (x) => ((f64[0] = x), i32[HI])
const low = (x) => ((f64[0] = x), u32[LO])
function words(hi, lo) {
  i32[HI] = hi
  u32[LO] = lo
  return f64[0]
}
// x * 2^k for a finite normal result, by editing the exponent field.
function scale(x, k) {
  if (k > 1023) return scale(x * 8.98846567431158e307, k - 1023)
  if (k < -1022) return scale(x * 2.2250738585072014e-308, k + 1022)
  return x * words((k + 1023) << 20, 0)
}

// --- sin, cos: Cody-Waite reduction by pi/2 (exact while |x| < 2^20 pi/2),
// then the fdlibm minimax kernels. Beyond that the reduction is still
// deterministic but loses accuracy; no simulation comes near.
const invpio2 = 6.36619772367581382433e-1,
  pio2_1 = 1.57079632673412561417,
  pio2_1t = 6.07710050650619224932e-11,
  pio2_2 = 6.0771005063039659766e-11,
  pio2_2t = 2.02226624879595063154e-21,
  pio2_3 = 2.0222662487111664558e-21,
  pio2_3t = 8.47842766036889956997e-32
let y0 = 0,
  y1 = 0
function reduce(x) {
  const t = Math.abs(x)
  const n = Math.floor(t * invpio2 + 0.5)
  let r = t - n * pio2_1,
    w = n * pio2_1t
  y0 = r - w
  const j = (high(t) >> 20) & 0x7ff
  if (j - ((high(y0) >> 20) & 0x7ff) > 16) {
    let u = r
    w = n * pio2_2
    r = u - w
    w = n * pio2_2t - (u - r - w)
    y0 = r - w
    if (j - ((high(y0) >> 20) & 0x7ff) > 49) {
      u = r
      w = n * pio2_3
      r = u - w
      w = n * pio2_3t - (u - r - w)
      y0 = r - w
    }
  }
  y1 = r - y0 - w
  if (x < 0) {
    y0 = -y0
    y1 = -y1
    return -n
  }
  return n
}
const S1 = -1.66666666666666324348e-1,
  S2 = 8.33333333332248946124e-3,
  S3 = -1.98412698298579493134e-4,
  S4 = 2.75573137070700676789e-6,
  S5 = -2.50507602534068634195e-8,
  S6 = 1.58969099521155010221e-10
function kernelSin(x, y, tail) {
  const z = x * x,
    v = z * x,
    r = S2 + z * (S3 + z * (S4 + z * (S5 + z * S6)))
  return tail ? x - (z * (0.5 * y - v * r) - y - v * S1) : x + v * (S1 + z * r)
}
const C1 = 4.16666666666666019037e-2,
  C2 = -1.38888888888741095749e-3,
  C3 = 2.48015872894767294178e-5,
  C4 = -2.75573143513906633035e-7,
  C5 = 2.0875723212981748279e-9,
  C6 = -1.13596475577881948265e-11
function kernelCos(x, y) {
  const ix = high(x) & 0x7fffffff
  const z = x * x,
    r = z * (C1 + z * (C2 + z * (C3 + z * (C4 + z * (C5 + z * C6)))))
  if (ix < 0x3fd33333) return 1 - (0.5 * z - (z * r - x * y))
  const qx = ix > 0x3fe90000 ? 0.28125 : words(ix - 0x00200000, 0)
  return 1 - qx - (0.5 * z - qx - (z * r - x * y))
}
export function sin(x) {
  const ix = high(x) & 0x7fffffff
  if (ix <= 0x3fe921fb) return ix < 0x3e400000 ? x : kernelSin(x, 0, false)
  if (ix >= 0x7ff00000) return NaN
  const n = reduce(x) & 3
  return n === 0
    ? kernelSin(y0, y1, true)
    : n === 1
      ? kernelCos(y0, y1)
      : n === 2
        ? -kernelSin(y0, y1, true)
        : -kernelCos(y0, y1)
}
export function cos(x) {
  const ix = high(x) & 0x7fffffff
  if (ix <= 0x3fe921fb) return ix < 0x3e400000 ? 1 : kernelCos(x, 0)
  if (ix >= 0x7ff00000) return NaN
  const n = reduce(x) & 3
  return n === 0
    ? kernelCos(y0, y1)
    : n === 1
      ? -kernelSin(y0, y1, true)
      : n === 2
        ? -kernelCos(y0, y1)
        : kernelSin(y0, y1, true)
}

// --- exp, expm1, tanh
const ln2HI = 6.9314718036912381649e-1,
  ln2LO = 1.90821492927058770002e-10,
  invln2 = 1.442695040888963387,
  P1 = 1.66666666666666019037e-1,
  P2 = -2.77777777770155933842e-3,
  P3 = 6.61375632143793436117e-5,
  P4 = -1.6533902205465251539e-6,
  P5 = 4.13813679705723846039e-8
export function exp(x) {
  if (x !== x) return NaN
  if (x > 7.09782712893383973096e2) return Infinity
  if (x < -7.4513321910194110842e2) return 0
  const hx = high(x) & 0x7fffffff
  let hi = 0,
    lo = 0,
    k = 0
  if (hx > 0x3fd62e42) {
    if (hx < 0x3ff0a2b2) {
      k = x < 0 ? -1 : 1
      hi = x - k * ln2HI
      lo = k * ln2LO
    } else {
      k = Math.trunc(invln2 * x + (x < 0 ? -0.5 : 0.5))
      hi = x - k * ln2HI
      lo = k * ln2LO
    }
    x = hi - lo
  } else if (hx < 0x3e300000) return 1 + x
  const t = x * x
  const c = x - t * (P1 + t * (P2 + t * (P3 + t * (P4 + t * P5))))
  if (k === 0) return 1 - ((x * c) / (c - 2) - x)
  return scale(1 - (lo - (x * c) / (2 - c) - hi), k)
}
const Q1 = -3.33333333333331316428e-2,
  Q2 = 1.58730158725481460165e-3,
  Q3 = -7.93650757867487942473e-5,
  Q4 = 4.00821782732936239552e-6,
  Q5 = -2.01099218183624371326e-7
export function expm1(x) {
  if (x !== x) return NaN
  const hx = high(x) & 0x7fffffff
  const negative = x < 0
  if (hx >= 0x4043687a) {
    if (negative) return -1
    if (x > 7.09782712893383973096e2) return Infinity
  }
  let k = 0,
    c = 0,
    hi,
    lo
  if (hx > 0x3fd62e42) {
    if (hx < 0x3ff0a2b2) {
      k = negative ? -1 : 1
      hi = x - k * ln2HI
      lo = k * ln2LO
    } else {
      k = Math.trunc(invln2 * x + (negative ? -0.5 : 0.5))
      hi = x - k * ln2HI
      lo = k * ln2LO
    }
    x = hi - lo
    c = hi - x - lo
  } else if (hx < 0x3c900000) return x
  const hfx = 0.5 * x,
    hxs = x * hfx
  const r1 = 1 + hxs * (Q1 + hxs * (Q2 + hxs * (Q3 + hxs * (Q4 + hxs * Q5))))
  const t = 3 - r1 * hfx
  let e = hxs * ((r1 - t) / (6 - x * t))
  if (k === 0) return x - (x * e - hxs)
  e = x * (e - c) - c
  e -= hxs
  if (k === -1) return 0.5 * (x - e) - 0.5
  if (k === 1) return x < -0.25 ? -2 * (e - (x + 0.5)) : 1 + 2 * (x - e)
  if (k <= -2 || k > 56) return scale(1 - (e - x), k) - 1
  if (k < 20) return scale(words(0x3ff00000 - (0x200000 >> k), 0) - (e - x), k)
  return scale(x - (e + words((0x3ff - k) << 20, 0)) + 1, k)
}
export function tanh(x) {
  if (x !== x) return NaN
  const ix = high(x) & 0x7fffffff
  let z
  if (ix >= 0x40360000) z = 1
  else if (ix < 0x3c800000) return x * (1 + x)
  else if (ix >= 0x3ff00000) z = 1 - 2 / (expm1(2 * Math.abs(x)) + 2)
  else {
    const t = expm1(-2 * Math.abs(x))
    z = -t / (t + 2)
  }
  return x < 0 ? -z : z
}

// --- atan, atan2
const atanhi = [
  4.63647609000806093515e-1, 7.85398163397448278999e-1, 9.82793723247329054082e-1, 1.570796326794896558,
]
const atanlo = [
  2.26987774529616870924e-17, 3.06161699786838301793e-17, 1.39033110312309984516e-17,
  6.12323399573676603587e-17,
]
const aT = [
  3.33333333333329318027e-1, -1.99999999998764832476e-1, 1.42857142725034663711e-1, -1.1111110405462355788e-1,
  9.09088713343650656196e-2, -7.69187620504482999495e-2, 6.66107313738753120669e-2,
  -5.83357013379057348645e-2, 4.97687799461593236017e-2, -3.6531572744216915527e-2, 1.62858201153657823623e-2,
]
export function atan(x) {
  if (x !== x) return NaN
  const ix = high(x) & 0x7fffffff
  if (ix >= 0x44100000) return x > 0 ? atanhi[3] + atanlo[3] : -atanhi[3] - atanlo[3]
  let id = -1
  const negative = x < 0
  if (ix < 0x3fdc0000) {
    if (ix < 0x3e400000) return x
  } else {
    x = Math.abs(x)
    if (ix < 0x3ff30000) {
      if (ix < 0x3fe60000) {
        id = 0
        x = (2 * x - 1) / (2 + x)
      } else {
        id = 1
        x = (x - 1) / (x + 1)
      }
    } else if (ix < 0x40038000) {
      id = 2
      x = (x - 1.5) / (1 + 1.5 * x)
    } else {
      id = 3
      x = -1 / x
    }
  }
  const z = x * x,
    w = z * z
  const s1 = z * (aT[0] + w * (aT[2] + w * (aT[4] + w * (aT[6] + w * (aT[8] + w * aT[10])))))
  const s2 = w * (aT[1] + w * (aT[3] + w * (aT[5] + w * (aT[7] + w * aT[9]))))
  if (id < 0) return x - x * (s1 + s2)
  const r = atanhi[id] - (x * (s1 + s2) - atanlo[id] - x)
  return negative ? -r : r
}
const pi = 3.141592653589793116,
  piLo = 1.2246467991473531772e-16,
  pio2 = 1.570796326794896558,
  pio4 = 7.85398163397448279e-1
export function atan2(y, x) {
  if (x !== x || y !== y) return NaN
  if (x === 1) return atan(y)
  const hx = high(x),
    hy = high(y)
  const m = (hy < 0 ? 1 : 0) | (hx < 0 ? 2 : 0)
  if (y === 0) return m < 2 ? y : m === 2 ? pi : -pi
  if (x === 0) return y < 0 ? -pio2 : pio2
  if (x === Infinity || x === -Infinity) {
    if (y === Infinity || y === -Infinity) return [pio4, -pio4, 3 * pio4, -3 * pio4][m]
    return [0, -0, pi, -pi][m]
  }
  if (y === Infinity || y === -Infinity) return y < 0 ? -pio2 : pio2
  const k = ((hy & 0x7fffffff) - (hx & 0x7fffffff)) >> 20
  let z,
    quadrant = m
  if (k > 60) {
    z = pio2 + 0.5 * piLo
    quadrant &= 1
  } else if (hx < 0 && k < -60) z = 0
  else z = atan(Math.abs(y / x))
  return quadrant === 0 ? z : quadrant === 1 ? -z : quadrant === 2 ? pi - (z - piLo) : z - piLo - pi
}
// fdlibm acos. three.js Quaternion.angleTo reaches it from the ragdoll score.
const pio2Hi = 1.570796326794896558,
  pio2Lo = 6.12323399573676603587e-17,
  pS0 = 1.66666666666666657415e-1,
  pS1 = -3.25565818622400915405e-1,
  pS2 = 2.01212532134862925881e-1,
  pS3 = -4.00555345006794114027e-2,
  pS4 = 7.91534994289814532176e-4,
  pS5 = 3.4793310759602116757e-5,
  qS1 = -2.40339491173441421878,
  qS2 = 2.02094576023350569471,
  qS3 = -6.8828397160545329303e-1,
  qS4 = 7.70381505559019352791e-2
const ratio = (z) =>
  (z * (pS0 + z * (pS1 + z * (pS2 + z * (pS3 + z * (pS4 + z * pS5)))))) /
  (1 + z * (qS1 + z * (qS2 + z * (qS3 + z * qS4))))
export function acos(x) {
  const hx = high(x),
    ix = hx & 0x7fffffff
  if (ix >= 0x3ff00000) {
    if (x === 1) return 0
    if (x === -1) return pi + 2 * pio2Lo
    return NaN
  }
  if (ix < 0x3fe00000) {
    if (ix <= 0x3c600000) return pio2Hi + pio2Lo
    return pio2Hi - (x - (pio2Lo - x * ratio(x * x)))
  }
  if (hx < 0) {
    const z = (1 + x) * 0.5,
      s = Math.sqrt(z)
    return pi - 2 * (s + (ratio(z) * s - pio2Lo))
  }
  const z = (1 - x) * 0.5,
    s = Math.sqrt(z)
  const df = words(high(s), 0)
  const c = (z - df * df) / (s + df)
  return 2 * (df + (ratio(z) * s + c))
}

// --- hypot: V8's algorithm (normalise by the largest magnitude, Kahan sum
// of squares in argument order), so Node results stay bit-identical.
export function hypot() {
  const n = arguments.length
  let big = 0,
    nan = false
  for (let i = 0; i < n; i++) {
    const v = Math.abs(+arguments[i])
    if (v !== v) nan = true
    else if (v > big) big = v
  }
  if (big === Infinity) return Infinity
  if (nan) return NaN
  if (big === 0) return 0
  let sum = 0,
    compensation = 0
  for (let i = 0; i < n; i++) {
    const v = Math.abs(+arguments[i]) / big
    const summand = v * v - compensation
    const preliminary = sum + summand
    compensation = preliminary - sum - summand
    sum = preliminary
  }
  return Math.sqrt(sum) * big
}

// --- pow: fdlibm e_pow.c as used by V8 (Math.pow and the ** operator), with
// the JavaScript rules for NaN exponents and (+-1) ** +-Infinity. The **
// operator cannot be swapped at run time; code must call pow() instead.
const bp = [1, 1.5],
  dpH = [0, 5.84962487220764160156e-1],
  dpL = [0, 1.35003920212974897128e-8],
  two53 = 9007199254740992,
  L1 = 5.99999999999994648725e-1,
  L2 = 4.28571428578550184252e-1,
  L3 = 3.33333329818377432918e-1,
  L4 = 2.72728123808534006489e-1,
  L5 = 2.30660745775561754067e-1,
  L6 = 2.06975017800338417784e-1,
  lg2 = 6.93147180559945286227e-1,
  lg2H = 6.93147182464599609375e-1,
  lg2L = -1.90465429995776804525e-9,
  ovt = 8.0085662595372944372e-17,
  cp = 9.61796693925975554329e-1,
  cpH = 9.61796700954437255859e-1,
  cpL = -7.02846165095275826516e-9,
  ivln2 = 1.442695040888963387,
  ivln2H = 1.44269502162933349609,
  ivln2L = 1.92596299112661746887e-8
const lowZero = (x) => words(high(x), 0)
export function pow(x, y) {
  if (y !== y) return NaN
  if (y === 0) return 1
  if ((x === 1 || x === -1) && (y === Infinity || y === -Infinity)) return NaN
  const hx = high(x),
    lx = low(x),
    hy = high(y),
    ly = low(y)
  let ix = hx & 0x7fffffff
  const iy = hy & 0x7fffffff
  if (x === 1) return 1
  if (x !== x) return NaN
  // yisint: 0 not an integer, 1 odd, 2 even (only needed for x < 0).
  let yisint = 0
  if (hx < 0) {
    if (iy >= 0x43400000) yisint = 2
    else if (iy >= 0x3ff00000) {
      const k = (iy >> 20) - 0x3ff
      if (k > 20) {
        const j = ly >>> (52 - k)
        if ((j << (52 - k)) >>> 0 === ly) yisint = 2 - (j & 1)
      } else if (ly === 0) {
        const j = iy >> (20 - k)
        if (j << (20 - k) === iy) yisint = 2 - (j & 1)
      }
    }
  }
  if (ly === 0) {
    if (iy === 0x7ff00000) {
      if (ix >= 0x3ff00000) return hy >= 0 ? y : 0
      return hy < 0 ? -y : 0
    }
    if (iy === 0x3ff00000) return hy < 0 ? 1 / x : x
    if (hy === 0x40000000) return x * x
    if (hy === 0x3fe00000 && hx >= 0) return Math.sqrt(x)
  }
  let ax = Math.abs(x)
  if (lx === 0 && (ix === 0x7ff00000 || ix === 0 || ix === 0x3ff00000)) {
    let z = ax
    if (hy < 0) z = 1 / z
    if (hx < 0) {
      if (((ix - 0x3ff00000) | yisint) === 0) z = NaN
      else if (yisint === 1) z = -z
    }
    return z
  }
  let n = (hx >>> 31) - 1
  if ((n | yisint) === 0) return NaN
  const sign = (n | (yisint - 1)) === 0 ? -1 : 1
  let t1, t2
  if (iy > 0x41e00000) {
    if (iy > 0x43f00000) {
      if (ix <= 0x3fefffff) return hy < 0 ? Infinity : 0
      if (ix >= 0x3ff00000) return hy > 0 ? Infinity : 0
    }
    if (ix < 0x3fefffff) return hy < 0 ? sign * Infinity : sign * 0
    if (ix > 0x3ff00000) return hy > 0 ? sign * Infinity : sign * 0
    const t = ax - 1
    const w = t * t * (0.5 - t * (0.3333333333333333 - t * 0.25))
    const u = ivln2H * t
    const v = t * ivln2L - w * ivln2
    t1 = lowZero(u + v)
    t2 = v - (t1 - u)
  } else {
    n = 0
    if (ix < 0x00100000) {
      ax *= two53
      n -= 53
      ix = high(ax)
    }
    n += (ix >> 20) - 0x3ff
    const j = ix & 0x000fffff
    let k
    ix = j | 0x3ff00000
    if (j <= 0x3988e) k = 0
    else if (j < 0xbb67a) k = 1
    else {
      k = 0
      n += 1
      ix -= 0x00100000
    }
    ax = words(ix, low(ax))
    const u0 = ax - bp[k]
    const v0 = 1 / (ax + bp[k])
    const ss = u0 * v0
    const sH = lowZero(ss)
    let tH = words(((ix >> 1) | 0x20000000) + 0x00080000 + (k << 18), 0)
    let tL = ax - (tH - bp[k])
    const sL = v0 * (u0 - sH * tH - sH * tL)
    let s2 = ss * ss
    let r = s2 * s2 * (L1 + s2 * (L2 + s2 * (L3 + s2 * (L4 + s2 * (L5 + s2 * L6)))))
    r += sL * (sH + ss)
    s2 = sH * sH
    tH = lowZero(3 + s2 + r)
    tL = r - (tH - 3 - s2)
    const u = sH * tH
    const v = sL * tH + tL * ss
    const pH = lowZero(u + v)
    const pL = v - (pH - u)
    const zH = cpH * pH
    const zL = cpL * pH + pL * cp + dpL[k]
    const t = n
    t1 = lowZero(zH + zL + dpH[k] + t)
    t2 = zL - (t1 - t - dpH[k] - zH)
  }
  const y1 = lowZero(y)
  const pL = (y - y1) * t1 + y * t2
  let pH = y1 * t1
  let z = pL + pH
  let j = high(z)
  const i0 = low(z)
  if (j >= 0x40900000) {
    if (((j - 0x40900000) | i0) !== 0 || pL + ovt > z - pH) return sign * Infinity
  } else if ((j & 0x7fffffff) >= 0x4090cc00) {
    if (((j - 0xc090cc00) | i0) !== 0 || pL <= z - pH) return sign * 0
  }
  const i = j & 0x7fffffff
  let k = (i >> 20) - 0x3ff
  n = 0
  if (i > 0x3fe00000) {
    n = j + (0x00100000 >> (k + 1))
    k = ((n & 0x7fffffff) >> 20) - 0x3ff
    const t = words(n & ~(0x000fffff >> k), 0)
    n = ((n & 0x000fffff) | 0x00100000) >> (20 - k)
    if (j < 0) n = -n
    pH -= t
  }
  const t = lowZero(pL + pH)
  const u = t * lg2H
  const v = (pL - (t - pH)) * lg2 + t * lg2L
  z = u + v
  const w = v - (z - u)
  const tt = z * z
  const tz = z - tt * (P1 + tt * (P2 + tt * (P3 + tt * (P4 + tt * P5))))
  const r = (z * tz) / (tz - 2) - (w + z * w)
  z = 1 - (r - z)
  j = high(z) + (n << 20)
  z = j >> 20 <= 0 ? scale(z, n) : words(j, low(z))
  return sign * z
}

// Bit-identical to V8's Math.* (Node, Chromium), deterministic everywhere.
export const detMath = { sin, cos, exp, expm1, tanh, atan, atan2, acos, hypot }

// Swap these into the global Math (before any simulation module is loaded,
// since several destructure Math at import). For experiments and a future
// physics version only. pow is opt-in: unlike the others it is not V8's
// algorithm, so it changes results even under V8. Returns a restore function.
export function installDetMath(target = Math, { withPow = false } = {}) {
  const swap = withPow ? { ...detMath, pow } : detMath
  const saved = Object.fromEntries(Object.keys(swap).map((k) => [k, target[k]]))
  Object.assign(target, swap)
  return () => Object.assign(target, saved)
}
