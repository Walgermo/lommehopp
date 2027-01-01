import { Vector3 } from 'three/webgpu'

// Signed sharpness from the dihedral angle. Weld only for analysis, within
// one detachable part. Ignore open, doubled and inconsistently wound edges.
export function partWear({ attributes: { position: p }, index }) {
  const weld = new Map(),
    edges = new Map(),
    ids = new Uint32Array(p.count)
  for (let i = 0; i < p.count; i++) {
    const key = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => Math.round(v * 1e5)).join('/')
    if (!weld.has(key)) weld.set(key, weld.size)
    ids[i] = weld.get(key)
  }
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3()
  const read = (i) => (index ? index.getX(i) : i)
  function edge(i, j, n) {
    const x = ids[i],
      y = ids[j]
    if (x === y) return
    const key = Math.min(x, y) * p.count + Math.max(x, y)
    const e = edges.get(key)
    if (!e) edges.set(key, { i, j, n, count: 1 })
    else if (++e.count === 2 && ids[e.j] === x) e.other = n
  }
  for (let i = 0; i < (index?.count ?? p.count); i += 3) {
    const u = read(i),
      v = read(i + 1),
      w = read(i + 2)
    a.fromBufferAttribute(p, u)
    b.fromBufferAttribute(p, v).sub(a)
    c.fromBufferAttribute(p, w).sub(a)
    const normal = new Vector3().crossVectors(b, c)
    if (normal.lengthSq() < 1e-18) continue
    normal.normalize()
    edge(u, v, normal)
    edge(v, w, normal)
    edge(w, u, normal)
  }
  const mask = new Float32Array(weld.size)
  for (const { i, j, n, count, other } of edges.values()) {
    if (count !== 2 || !other) continue
    const dot = n.dot(other)
    if (dot < -0.97 || dot > 0.995) continue
    const tangent = b.fromBufferAttribute(p, j).sub(a.fromBufferAttribute(p, i))
    const sign = Math.sign(c.crossVectors(n, other).dot(tangent))
    const strength = sign * Math.sqrt((1 - dot) * 0.5)
    for (const id of [ids[i], ids[j]]) if (Math.abs(strength) > Math.abs(mask[id])) mask[id] = strength
  }
  return Float32Array.from(ids, (id) => mask[id])
}

export function ageFinish(paint, i, edge, finish, exposure) {
  const lip = Math.max(0, edge),
    cavity = Math.min(0, edge)
  const light = 1 + cavity * 0.36 + lip * (finish === 'steel' ? 0.23 : 0.12)
  const bleach = finish === 'wood' ? 0.047 * exposure : 0
  const chip = finish === 'enamel' ? lip * 0.24 : 0
  paint.setXYZ(
    i,
    paint.getX(i) * light * (1 - chip) + bleach,
    paint.getY(i) * light + bleach * 0.8 + chip * 0.13,
    paint.getZ(i) * light + bleach * 0.65 + chip * 0.05,
  )
}
