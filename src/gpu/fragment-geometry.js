import { BufferGeometry, Float32BufferAttribute } from 'three/webgpu'

// Particle size is fixed by the launch seed. Use it for LOD so a flake
// never changes its silhouette halfway through a slow-motion replay.
// Y is the thin axis and the direction of the resting surface normal.
export function fragmentGeometry(large) {
  const g = new BufferGeometry()
  const vertices = []
  const faces = []
  if (large) {
    // The widest ring sits just below the glaze. An asymmetric bevel
    // catches light along the chipped edge, even after the flake lands.
    const rim = [
      [-0.51, -0.18],
      [-0.26, 0.42],
      [0.38, 0.24],
      [0.54, -0.15],
      [-0.02, -0.49],
    ]
    const n = rim.length
    for (const [scale, y] of [
      [0.69, -0.49],
      [1, 0.08],
      [0.83, 0.46],
    ]) {
      for (const [x, z] of rim) vertices.push(x * scale, y + x * 0.15, z * scale)
    }
    for (let i = 0; i < 2 * n; i++) {
      const j = (i + 1) % n ? i + 1 : i + 1 - n
      faces.push(i, j, i + n, j, j + n, i + n)
    }
    for (let i = 1; i < n - 1; i++) faces.push(0, i + 1, i, 2 * n, 2 * n + i, 2 * n + i + 1)
  } else {
    // A narrow kite with two off-centre tips for millimetre-scale grit.
    vertices.push(-0.55, 0, -0.11, -0.16, 0, 0.48, 0.56, 0, 0.08, 0.07, 0, -0.48)
    vertices.push(-0.1, 0.52, 0.05, 0.07, -0.48, -0.04)
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4
      faces.push(i, j, 4, j, i, 5)
    }
  }
  g.setIndex(faces)
  g.setAttribute('position', new Float32BufferAttribute(vertices, 3))
  g.computeVertexNormals()
  return g
}
