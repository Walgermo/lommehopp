import { computeVertexNormals } from '../gpu/fast-normals.js'
import * as T from 'three/webgpu'

// One short knitted tail behind the collar. Bend along its length so that the
// knot stays fixed to the neck through turns, landings and replay seeks.
export function createScarf() {
  const segments = 18
  const geometry = new T.PlaneGeometry(1, 1, 1, segments)
  const vertices = geometry.attributes.position
  vertices.setUsage(T.DynamicDrawUsage)
  const colors = new T.BufferAttribute(new Float32Array(vertices.count * 3), 3)
  geometry.setAttribute('color', colors)
  const fabric = new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide, roughness: 0.86 })
  const mesh = new T.Mesh(geometry, fabric)
  mesh.name = 'scarf'
  mesh.frustumCulled = false
  function fit(hex, body) {
    // The low tuck puts the Alpine shoulders directly behind the neck.
    mesh.position.set(-0.05, -0.115, 0.145)
    mesh.rotation.set(body === 2 ? -0.69 : 0, 0, 0)
    const yarn = new T.Color(hex)
    const thread = new T.Color(hex === '#f8f3df' ? 0x15243c : 0xfff4dc)
    for (let i = 0; i <= segments; i++) {
      const c = i === 13 || i === 16 ? thread : yarn
      for (let j = 0; j < 2; j++) colors.setXYZ(i * 2 + j, c.r, c.g, c.b)
    }
    colors.needsUpdate = true
  }
  function move(t, wind, turn, shock) {
    const lift = 0.08 + 0.22 * wind
    let x = 0,
      y = 0,
      z = 0
    for (let i = 0; i <= segments; i++) {
      const u = i / segments
      const ripple = Math.sin(13 * t - 7 * u)
      const angle = 0.44 - u * (1.32 - 0.99 * wind + shock * 0.52 + lift * ripple)
      const twist = u * (0.62 * turn + lift * Math.cos(9 * t - 5 * u))
      const w = 0.052 * Math.cos(twist),
        h = 0.052 * Math.sin(twist)
      vertices.setXYZ(2 * i, x - w, y - h, z)
      vertices.setXYZ(2 * i + 1, x + w, y + h, z)
      x += 0.012 * twist
      y += 0.024 * Math.sin(angle)
      z += 0.024 * Math.cos(angle)
    }
    vertices.needsUpdate = true
    computeVertexNormals(geometry)
  }
  move(0, 0, 0, 0)
  return { mesh, fit, move }
}
