import * as T from 'three'
// Larger crumbs share the emitter with the spray, but have a separate
// ballistic phase, an inelastic bounce and a damped roll on the actual bed.
export function granules(scene, terrain, quality) {
  const capacity = 96,
    events = [],
    tmp = new T.Object3D()
  const mesh = new T.InstancedMesh(
    new T.IcosahedronGeometry(1, 0),
    new T.MeshStandardMaterial({
      color: 0xe3effa,
      roughness: 0.78,
      flatShading: true,
    }),
    capacity,
  )
  mesh.receiveShadow = true
  mesh.frustumCulled = false
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  scene.add(mesh)
  let next = 0
  function emit(x, y, z, vx, vy, vz, t, size, seed, n) {
    if (size < 0.036 || size >= 0.14 || seed > 0.15) return
    const normalSpeed = Math.max(0, vx * n[0] + vy * n[1] + vz * n[2])
    const hit = (normalSpeed + Math.sqrt(normalSpeed ** 2 + 0.78)) / 9.81
    events[next] = { x, y, z, vx, vy, vz, t, size, seed, hit, normalSpeed }
    next = (next + 1) % capacity
  }
  function draw(clock) {
    mesh.count = 0
    if (!quality.value) return
    for (const e of events) {
      const age = clock - e.t
      if (age < 0 || age > 1.47 || (quality.value === 1 && e.seed > 0.082)) continue
      const roll = Math.max(0, age - e.hit)
      const travel = age - roll + 0.075 * (1 - Math.exp(-5 * roll))
      const x = e.x + travel * e.vx,
        z = e.z + travel * e.vz
      const ground = terrain.height(x, -z)
      const r = e.size * (0.89 + e.seed) * (1 - T.MathUtils.smoothstep(age, 1.02, 1.47))
      const y =
        roll > 0
          ? ground + Math.max(0, 0.24 * roll * e.normalSpeed - 4.905 * roll * roll)
          : e.y + age * (e.vy - 4.905 * age)
      tmp.position.set(x, Math.max(ground, y) + r * 0.59, z)
      tmp.rotation.set(travel * e.vz * 2, age * 5 + e.seed * 82, -travel * e.vx * 2)
      tmp.scale.set(r * 0.86, r * 0.69, r)
      tmp.updateMatrix()
      mesh.setMatrixAt(mesh.count++, tmp.matrix)
    }
    mesh.castShadow = quality.value === 2
    mesh.instanceMatrix.needsUpdate = true
  }
  return {
    emit,
    draw,
    reset() {
      events.length = next = 0
    },
  }
}
