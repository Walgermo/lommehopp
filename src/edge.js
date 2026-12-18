import * as T from 'three/webgpu'
import { clamp } from './physics.js'
// Reconstruct the most recent grains from the same edge loads as the
// pressure strip. The close camera resolves sub-millimetre facets.
export function edgeCamera(scene, terrain) {
  const mesh = new T.InstancedMesh(
    new T.CylinderGeometry(0.93, 1, 0.48, 6),
    new T.MeshStandardMaterial({ color: 0xeaf6ff, roughness: 0.36 }),
    384,
  )
  mesh.frustumCulled = false
  mesh.receiveShadow = true
  const grain = new T.Object3D()
  scene.add(mesh)
  return (frames, r, enabled, side) => {
    mesh.visible = enabled
    if (!enabled) return
    mesh.count = 0
    for (let i = 0; i < 32; i++) {
      const f = frames[r.tick - i - 1]
      if (!f || f.air || !f.sink) continue
      let seed = f.tick * 1307
      const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
      const mass = side > 0 ? f.throwR : f.throwL
      const force = clamp(7 * mass + 0.31 * f.load + 0.23 * f.shock)
      const speed = Math.min(f.v, 23)
      for (let j = 0; j < 12; j++) {
        const along = rand() * 1.34 - 0.82,
          c = Math.cos(f.yaw),
          s = Math.sin(f.yaw)
        const x0 = f.x + side * 0.19 * c + along * s,
          b = f.s - side * 0.19 * s + along * c
        const a = i / 120
        const size = 0.002 + rand() ** 2 * (0.009 + 0.008 * force)
        const x = x0 + (0.63 * f.vx + side * (0.12 + rand() * 1.16 * force)) * a
        const u = b + speed * (0.18 + 0.76 * rand()) * a
        const floor = terrain.height(x, u)
        const y = terrain.height(x0, b) + (0.11 + rand() * 1.5 * force + 0.52 * f.vy) * a - 4.905 * a * a
        if (y < floor - 0.012) continue
        grain.position.set(x, Math.max(floor, y) + size * 0.4, -u)
        grain.rotation.set(23 * a + rand(), rand() * 6.28, 11 * a + rand() * 4)
        grain.scale.setScalar(size * (1 - i / 36))
        grain.updateMatrix()
        mesh.setMatrixAt(mesh.count++, grain.matrix)
      }
    }
    mesh.instanceMatrix.needsUpdate = true
  }
}
