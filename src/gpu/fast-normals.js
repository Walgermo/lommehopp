/**
 * BufferGeometry.computeVertexNormals without per-call garbage.
 *
 * Three's version runs every vertex through Vector3 temporaries. On animated
 * meshes (flags and pennants in every mode, see cloth.js) the sampling heap
 * profiler charged it ~1 MB of short-lived heap numbers per frame. This does
 * the same arithmetic in the same order on the typed arrays, including the
 * float32 rounding of each accumulation step, so the normals are bit-for-bit
 * identical (test/fast-normals.test.mjs). Anything but a plain indexed
 * Float32 position/normal layout falls back to Three.
 *
 * @param {import('three').BufferGeometry} geometry
 */
export function computeVertexNormals(geometry) {
  const index = geometry.index
  const position = geometry.attributes.position
  const normal = geometry.attributes.normal
  if (
    !index ||
    !position ||
    !normal ||
    position.isInterleavedBufferAttribute ||
    normal.isInterleavedBufferAttribute ||
    position.normalized ||
    normal.normalized ||
    position.itemSize !== 3 ||
    normal.itemSize !== 3 ||
    normal.count !== position.count ||
    !(position.array instanceof Float32Array) ||
    !(normal.array instanceof Float32Array)
  )
    return geometry.computeVertexNormals()
  const p = position.array,
    n = normal.array,
    idx = index.array
  n.fill(0)
  for (let i = 0, il = index.count; i < il; i += 3) {
    const a = idx[i] * 3,
      b = idx[i + 1] * 3,
      c = idx[i + 2] * 3
    const bx = p[b],
      by = p[b + 1],
      bz = p[b + 2]
    // cb = pC - pB, ab = pA - pB, cb × ab
    const cx = p[c] - bx,
      cy = p[c + 1] - by,
      cz = p[c + 2] - bz
    const ax = p[a] - bx,
      ay = p[a + 1] - by,
      az = p[a + 2] - bz
    const x = cy * az - cz * ay,
      y = cz * ax - cx * az,
      z = cx * ay - cy * ax
    n[a] += x
    n[a + 1] += y
    n[a + 2] += z
    n[b] += x
    n[b + 1] += y
    n[b + 2] += z
    n[c] += x
    n[c + 1] += y
    n[c + 2] += z
  }
  for (let i = 0, il = n.length; i < il; i += 3) {
    const x = n[i],
      y = n[i + 1],
      z = n[i + 2]
    const scale = 1 / (Math.sqrt(x * x + y * y + z * z) || 1)
    n[i] = x * scale
    n[i + 1] = y * scale
    n[i + 2] = z * scale
  }
  normal.needsUpdate = true
}
