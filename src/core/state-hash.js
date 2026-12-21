// Bit-exact fingerprint of plain simulation state. Numbers hash by their
// IEEE-754 bits (so -0, NaN payloads and the last ulp all count), object keys
// are sorted, functions are skipped and repeated references hash as a back
// reference. Pure JS so Node and every browser engine produce the same digest.
const bits = new DataView(new ArrayBuffer(8))

export function hashState(value) {
  let a = 0x811c9dc5,
    b = 0x9e3779b9
  const word = (w) => {
    a = Math.imul(a ^ w, 0x01000193)
    b = Math.imul(b ^ w, 0x85ebca6b)
    b ^= b >>> 13
  }
  const text = (s) => {
    word(s.length)
    for (let i = 0; i < s.length; i++) word(s.charCodeAt(i))
  }
  const seen = new Map()
  function walk(v) {
    switch (typeof v) {
      case 'number':
        bits.setFloat64(0, v, true)
        word(1)
        word(bits.getUint32(0, true))
        word(bits.getUint32(4, true))
        return
      case 'string':
        word(2)
        return text(v)
      case 'boolean':
        return word(v ? 3 : 4)
      case 'undefined':
        return word(5)
      case 'bigint':
        word(6)
        return text(v.toString())
      case 'function':
      case 'symbol':
        return word(7)
    }
    if (v === null) return word(8)
    const ref = seen.get(v)
    if (ref !== undefined) {
      word(9)
      return word(ref)
    }
    seen.set(v, seen.size)
    if (Array.isArray(v) || ArrayBuffer.isView(v)) {
      word(10)
      word(v.length)
      for (let i = 0; i < v.length; i++) walk(v[i])
      return
    }
    if (v instanceof Map || v instanceof Set) {
      word(v instanceof Map ? 11 : 12)
      word(v.size)
      for (const e of v) walk(e)
      return
    }
    word(13)
    const keys = Object.keys(v).sort()
    for (const k of keys) {
      if (typeof v[k] === 'function') continue
      text(k)
      walk(v[k])
    }
    word(14)
  }
  walk(value)
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0')
}
