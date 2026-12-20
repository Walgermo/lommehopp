import { flutter } from './cloth.js'
import { calderaFinish } from './gpu/caldera.js'
import * as T from 'three/webgpu'
// A small route marker and wind pennant at the cairn. No start gate.
export function summit(scene, m) {
  const cairn = new T.Group()
  const x = -9.84,
    s = 2.3
  cairn.position.set(x, m.height(x, s), -s)
  scene.add(cairn)
  const stone = calderaFinish(
    new T.MeshStandardNodeMaterial({ color: 0x585964, roughness: 0.97, flatShading: true }),
    'basalt',
    { repeat: [2, 0.7], strength: 0.48, contrast: 0.78 },
  )
  const snow = new T.MeshStandardMaterial({ color: 0xedf6ff })
  function put(geo, mat, x, y, z) {
    const mesh = new T.Mesh(geo, mat)
    mesh.position.set(x, y, z)
    mesh.castShadow = mesh.receiveShadow = true
    cairn.add(mesh)
    return mesh
  }
  for (let i = 0; i < 6; i++) {
    const w = 1.42 - i * 0.175
    for (const cap of [false, true]) {
      const b = put(
        new T.DodecahedronGeometry(1),
        cap ? snow : stone,
        0.16 * Math.cos(i * 2),
        i * 0.46 + (cap ? 0.225 : 0),
        0.11 * Math.sin(i),
      )
      b.scale.set(w * (cap ? 0.92 : 1), cap ? 0.19 : 0.39, w * 0.84)
      b.rotation.y = i * 2.4
      b.rotation.z = 0.13 * Math.sin(i)
    }
  }
  const mast = calderaFinish(
    new T.MeshStandardNodeMaterial({ color: 0x585964, roughness: 0.62, metalness: 0.26 }),
    'steel',
    { repeat: [1, 6] },
  )
  put(new T.CylinderGeometry(0.042, 0.068, 5.5, 10), mast, 0, 2.64, 0)
  return flutter(scene, x, m.height(x, s) + 4.83, s, 2.44, 0.95, { color: 0xe73018 })
}
