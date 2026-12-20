import * as T from 'three/webgpu'

export function sharedGeometry(geometry, index = geometry.index) {
  const view = new T.BufferGeometry()
  view.setIndex(index)
  for (const [k, attr] of Object.entries(geometry.attributes)) view.setAttribute(k, attr)
  return view
}

// Coalesce nearby vertices on distant figures, sharing the original GLB's
// attributes. This only changes the index buffer and runs once at load.
export function distant(geometry) {
  const { position } = geometry.attributes
  const cells = new Map()
  const indices = []
  function representative(i) {
    const x = Math.round(position.getX(i) * 31)
    const y = Math.round(position.getY(i) * 31)
    const z = Math.round(position.getZ(i) * 31)
    const key = x + 256 * (y + z * 256)
    if (!cells.has(key)) cells.set(key, i)
    return cells.get(key)
  }
  const a = geometry.index.array
  for (let i = 0; i < a.length; i += 3) {
    const u = representative(a[i]),
      v = representative(a[i + 1]),
      w = representative(a[i + 2])
    if (u !== v && v !== w && u !== w) indices.push(u, v, w)
  }
  return sharedGeometry(geometry, indices)
}
